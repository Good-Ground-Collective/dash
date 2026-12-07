// Package selfupdate keeps the bench daemon current from the bench-daemon-v*
// releases of its GitHub repository. It finds the newest release, downloads
// the binary for this operating system and architecture, verifies it against
// the release's checksums.txt, itself verified against the pinned release
// signing key, and replaces the running binary atomically.
package selfupdate

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"time"
)

// DefaultInterval is how often a running daemon looks for a newer release.
const DefaultInterval = time.Hour

// DefaultInitialDelay is how long a daemon that has just started waits before
// its first check, so a daemon restarted in a loop does not call GitHub on
// every start.
const DefaultInitialDelay = time.Minute

const maxBinaryBytes = 256 << 20

// ErrDevelopmentBuild means the running binary has no release version, so
// there is nothing to compare a release with.
var ErrDevelopmentBuild = errors.New("this is a development build, not a release, so it has no version to update from")

// Updater replaces the daemon's binary with the newest release. Every
// address, path and clock is a field so tests run against a fake release
// server and a temporary directory.
type Updater struct {
	// Current is the version stamped into the running binary.
	Current string

	// OS and Arch are the bench's GOOS and GOARCH, which name the release
	// asset bench-daemon-<OS>-<Arch>.
	OS   string
	Arch string

	// Repo is the GitHub repository as owner/name, and APIURL is the GitHub
	// API's base address.
	Repo   string
	APIURL string

	// HTTPClient fetches the release list and the assets. A nil client means
	// http.DefaultClient.
	HTTPClient *http.Client

	// SigningKey is the release signing public key in OpenSSH one-line
	// format. An empty or unparseable key refuses every update.
	SigningKey string

	// Executable is the binary that gets replaced.
	Executable string

	// StatePath is where the last check is recorded for `status`.
	StatePath string

	// Out receives a line for each check that did something and each refusal.
	Out io.Writer

	// Interval and InitialDelay pace Run. Zero means the defaults.
	Interval     time.Duration
	InitialDelay time.Duration

	// Rename swaps the verified binary into place. A nil Rename means
	// os.Rename.
	Rename func(oldPath, newPath string) error

	// Now is the clock. A nil Now means time.Now.
	Now func() time.Time
}

func (u *Updater) client() *http.Client {
	if u.HTTPClient == nil {
		return http.DefaultClient
	}
	return u.HTTPClient
}

func (u *Updater) now() time.Time {
	if u.Now == nil {
		return time.Now()
	}
	return u.Now()
}

func (u *Updater) rename() func(string, string) error {
	if u.Rename == nil {
		return os.Rename
	}
	return u.Rename
}

func (u *Updater) say(format string, args ...any) {
	if u.Out == nil {
		return
	}
	_, _ = fmt.Fprintf(u.Out, format+"\n", args...)
}

func (u *Updater) assetName() string {
	return "bench-daemon-" + u.OS + "-" + u.Arch
}

// Check looks for a newer release without installing it, and records what it
// found.
func (u *Updater) Check(ctx context.Context) (Check, error) {
	return u.run(ctx, false, pinnedMLDSA65Key, (*os.File).Sync)
}

// Update installs the newest release when it is newer than the running
// binary, and records what happened. The running process keeps going on the
// old code; the new binary starts the next time the service manager starts
// the daemon.
func (u *Updater) Update(ctx context.Context) (Check, error) {
	return u.run(ctx, true, pinnedMLDSA65Key, (*os.File).Sync)
}

func (u *Updater) run(ctx context.Context, install bool, key []byte, syncMarker func(*os.File) error) (Check, error) {
	check, err := u.attempt(ctx, install, key, syncMarker)
	if err != nil {
		check = Check{Outcome: OutcomeFailed, Error: err.Error()}
	}
	check.At = u.now()

	if u.StatePath != "" {
		if saveErr := saveCheck(u.StatePath, check); saveErr != nil {
			u.say("Could not record the update check: %v", saveErr)
		}
	}
	return check, err
}

func (u *Updater) attempt(ctx context.Context, install bool, key []byte, syncMarker func(*os.File) error) (Check, error) {
	current, ok := ParseVersion(u.Current)
	if !ok {
		return Check{}, ErrDevelopmentBuild
	}

	if key != nil {
		var result Check
		err := withFloorLock(ctx, u.Executable, func(lock *os.File) error {
			floor, err := readFloor(ctx, u.Executable, current, lock, syncMarker)
			if err != nil {
				return err
			}
			result, err = u.attemptRelease(ctx, install, current, &floor, key)
			return err
		})
		return result, err
	}
	return u.attemptRelease(ctx, install, current, nil, key)
}

func (u *Updater) attemptRelease(ctx context.Context, install bool, current Version, floor *versionFloor, key []byte) (Check, error) {
	latest, err := u.latestRelease(ctx)
	if err != nil {
		return Check{}, err
	}
	if floor != nil {
		if err := floor.check(latest.Version, ""); err != nil {
			return Check{}, err
		}
	}
	found := Check{Latest: latest.Version.String(), Outcome: OutcomeCurrent}
	if latest.Version.Compare(current) <= 0 {
		return found, nil
	}

	found.Outcome = OutcomeAvailable
	if !install {
		return found, nil
	}

	if err := u.install(ctx, latest, floor, key); err != nil {
		return Check{}, fmt.Errorf("update to %s: %w", latest.Version, err)
	}
	found.Outcome = OutcomeUpdated
	return found, nil
}

func (u *Updater) install(ctx context.Context, release Release, floor *versionFloor, key []byte) error {
	asset := u.assetName()
	binaryURL, err := release.assetURL(asset)
	if err != nil {
		return err
	}
	checksumsURL, err := release.assetURL(checksumsAsset)
	if err != nil {
		return err
	}

	signatureURL, err := release.assetURL(signatureAsset)
	if err != nil {
		return fmt.Errorf("%w: release has no %s", ErrBadSignature, signatureAsset)
	}

	checksums, err := u.download(ctx, checksumsURL, maxBinaryBytes)
	if err != nil {
		return err
	}
	signature, err := u.download(ctx, signatureURL, maxBinaryBytes)
	if err != nil {
		return err
	}
	if err := verifySignature(u.SigningKey, checksums, signature); err != nil {
		return err
	}
	if key != nil {
		if err := u.verifyMLDSA65(ctx, release, checksums, key); err != nil {
			return err
		}
	}
	if err := checkChecksumsHeader(string(checksums), release.Tag); err != nil {
		return err
	}
	want, err := checksumFor(string(checksums), asset)
	if err != nil {
		return err
	}

	binary, err := u.download(ctx, binaryURL, maxBinaryBytes)
	if err != nil {
		return err
	}
	digest := sha256.Sum256(binary)
	if got := hex.EncodeToString(digest[:]); got != want {
		return fmt.Errorf("%w for %s: downloaded %s, %s lists %s", ErrChecksumMismatch, asset, got, checksumsAsset, want)
	}

	if floor != nil {
		if err := floor.check(release.Version, want); err != nil {
			return err
		}
		if err := writeFloor(ctx, floorPath(u.Executable), versionFloor{Version: release.Version.String(), Digest: want}); err != nil {
			return err
		}
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	if err := replaceFile(u.Executable, binary, 0o755, u.rename()); err != nil {
		return err
	}
	if floor != nil {
		return syncDirectory(context.WithoutCancel(ctx), filepath.Dir(u.Executable))
	}
	return nil
}

func (u *Updater) download(ctx context.Context, url string, limit int64) ([]byte, error) {
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, fmt.Errorf("build download request: %w", err)
	}

	response, err := u.client().Do(request)
	if err != nil {
		return nil, fmt.Errorf("download %s: %w", url, err)
	}
	defer func() { _ = response.Body.Close() }()
	if response.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("download %s: %s", url, response.Status)
	}

	body, err := io.ReadAll(io.LimitReader(response.Body, limit+1))
	if err != nil {
		return nil, fmt.Errorf("download %s: %w", url, err)
	}
	if int64(len(body)) > limit {
		return nil, fmt.Errorf("download %s: more than %d bytes", url, limit)
	}
	return body, nil
}
