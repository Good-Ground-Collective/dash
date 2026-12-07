package selfupdate

import (
	"context"
	"crypto/mldsa"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"testing/synctest"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/releasetest"
	"golang.org/x/sys/unix"
)

type fixtureUpdater struct {
	*Updater
	key        []byte
	syncMarker func(*os.File) error
}

func (u *fixtureUpdater) Update(ctx context.Context) (Check, error) {
	return u.run(ctx, true, u.key, u.syncMarker)
}
func (u *fixtureUpdater) Check(ctx context.Context) (Check, error) {
	return u.run(ctx, false, u.key, u.syncMarker)
}

func fixtureFloor(t *testing.T, u *fixtureUpdater) (versionFloor, error) {
	t.Helper()
	var floor versionFloor
	err := withFloorLock(t.Context(), u.Executable, func(lock *os.File) error {
		var err error
		floor, err = readFloor(t.Context(), u.Executable, Version{1, 0, 0}, lock, (*os.File).Sync)
		return err
	})
	return floor, err
}

func floorFixture(t *testing.T, version, binary string) (*fixtureUpdater, func(string, string)) {
	t.Helper()
	ssh, err := releasetest.NewSigner()
	if err != nil {
		t.Fatal(err)
	}
	key, err := mldsa.GenerateKey(mldsa.MLDSA65())
	if err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(t.TempDir(), "bench-daemon")
	if err := os.WriteFile(path, []byte("original"), 0755); err != nil {
		t.Fatal(err)
	}
	u := &fixtureUpdater{key: key.PublicKey().Bytes(), syncMarker: (*os.File).Sync, Updater: &Updater{Current: "1.0.0", OS: "linux", Arch: "amd64", Repo: releasetest.Repo, SigningKey: ssh.PublicKeyLine(), Executable: path}}
	setRelease := func(version, binary string) {
		t.Helper()
		release := releasetest.Release{Tag: "bench-daemon-v" + version, Binaries: map[string]string{"bench-daemon-linux-amd64": binary}, SignWith: ssh}
		signature, err := key.Sign(rand.Reader, []byte(releasetest.ChecksumsText(release)), &mldsa.Options{Context: "bench-daemon-release"})
		if err != nil {
			t.Fatal(err)
		}
		release.MLDSASignature = signature
		u.APIURL = releasetest.New(t, release).URL
	}
	setRelease(version, binary)
	return u, setRelease
}

func TestFloorResumesOnlyReservedArtifact(t *testing.T) {
	u, setRelease := floorFixture(t, "2.0.0", "verified")
	u.Rename = func(_, _ string) error { return errors.New("interrupted") }
	if _, err := u.Update(t.Context()); err == nil {
		t.Fatal("interrupted update succeeded")
	}
	if got, _ := os.ReadFile(u.Executable); string(got) != "original" {
		t.Fatalf("binary = %q, want original", got)
	}
	u.Rename = nil
	setRelease("1.5.0", "older")
	if _, err := u.Update(t.Context()); err == nil || !strings.Contains(err.Error(), "below installed version floor") {
		t.Fatalf("older update error = %v", err)
	}
	setRelease("2.0.0", "different")
	if _, err := u.Update(t.Context()); err == nil || !strings.Contains(err.Error(), "reserved artifact") {
		t.Fatalf("different update error = %v", err)
	}
	setRelease("2.0.0", "verified")
	if _, err := u.Update(t.Context()); err != nil {
		t.Fatalf("retry: %v", err)
	}
	if got, _ := os.ReadFile(u.Executable); string(got) != "verified" {
		t.Fatalf("binary = %q, want verified", got)
	}
	setRelease("1.5.0", "older")
	if _, err := u.Update(t.Context()); err == nil {
		t.Fatal("stale updater accepted older release")
	}
}

func TestFloorRejectsMalformedRecord(t *testing.T) {
	u, _ := floorFixture(t, "2.0.0", "verified")
	if err := os.WriteFile(floorPath(u.Executable), []byte("{}"), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := u.Update(t.Context()); err == nil {
		t.Fatal("malformed floor accepted")
	}
	if got, _ := os.ReadFile(u.Executable); string(got) != "original" {
		t.Fatalf("binary = %q, want original", got)
	}
}

func TestConcurrentStaleUpdaterCannotReplaceNewerVersion(t *testing.T) {
	u, setRelease := floorFixture(t, "2.0.0", "newer")
	olderUpdater := *u.Updater
	older := fixtureUpdater{Updater: &olderUpdater, key: u.key, syncMarker: u.syncMarker}
	setRelease("1.5.0", "older")
	older.APIURL, u.APIURL = u.APIURL, older.APIURL
	entered, proceed := make(chan struct{}), make(chan struct{})
	u.Rename = func(old, new string) error { close(entered); <-proceed; return os.Rename(old, new) }
	first := make(chan error, 1)
	go func() { _, err := u.Update(t.Context()); first <- err }()
	firstDone := false
	var release sync.Once
	defer func() {
		release.Do(func() { close(proceed) })
		if !firstDone {
			<-first
		}
	}()
	select {
	case <-entered:
	case err := <-first:
		firstDone = true
		t.Fatalf("first update ended before replacement: %v", err)
	}
	lock, err := openFloorFile(t.Context(), floorPath(u.Executable)+".lock", true)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = lock.Close() }()
	if err := unix.Flock(int(lock.Fd()), unix.LOCK_EX|unix.LOCK_NB); !errors.Is(err, unix.EWOULDBLOCK) && !errors.Is(err, unix.EAGAIN) {
		if err == nil {
			_ = unix.Flock(int(lock.Fd()), unix.LOCK_UN)
		}
		t.Fatalf("probe lock error = %v, want contention", err)
	}
	synctest.Test(t, func(t *testing.T) {
		ctx, cancel := context.WithCancel(t.Context())
		defer cancel()
		second := make(chan error, 1)
		go func() { _, err := older.Update(ctx); second <- err }()
		synctest.Wait()
		select {
		case err := <-second:
			t.Fatalf("contender ended before waiting: %v", err)
		default:
		}
		cancel()
		if err := <-second; !errors.Is(err, context.Canceled) {
			t.Fatalf("contending update error = %v, want cancellation", err)
		}
	})
	release.Do(func() { close(proceed) })
	if err := <-first; err != nil {
		firstDone = true
		t.Fatalf("newer update: %v", err)
	}
	firstDone = true
	if _, err := older.Update(t.Context()); err == nil {
		t.Fatal("stale update succeeded")
	}
	if got, _ := os.ReadFile(u.Executable); string(got) != "newer" {
		t.Fatalf("binary = %q, want newer", got)
	}
}

func TestFloorCannotAdvanceWithoutVerifiedArtifact(t *testing.T) {
	u, _ := floorFixture(t, "2.0.0", "verified")
	floor, err := fixtureFloor(t, u)
	if err != nil {
		t.Fatal(err)
	}
	u.SigningKey = "invalid"
	if _, err := u.Update(t.Context()); err == nil {
		t.Fatal("invalid signature accepted")
	}
	got, err := fixtureFloor(t, u)
	if err != nil || got != floor {
		t.Fatalf("floor after signature failure = %+v, %v; want %+v", got, err, floor)
	}
}

func TestFloorMustBePersistedBeforeReplacement(t *testing.T) {
	u, _ := floorFixture(t, "2.0.0", "verified")
	if err := os.Mkdir(floorPath(u.Executable), 0700); err != nil {
		t.Fatal(err)
	}
	if _, err := u.Update(t.Context()); err == nil {
		t.Fatal("unreadable floor accepted")
	}
	if got, _ := os.ReadFile(u.Executable); string(got) != "original" {
		t.Fatalf("binary = %q, want original", got)
	}
}

type corruptBinaryTransport struct{}

func (corruptBinaryTransport) RoundTrip(request *http.Request) (*http.Response, error) {
	response, err := http.DefaultTransport.RoundTrip(request)
	if err != nil {
		return nil, err
	}
	if strings.HasSuffix(request.URL.Path, "/bench-daemon-linux-amd64") {
		_ = response.Body.Close()
		response.Body = io.NopCloser(strings.NewReader("tampered"))
	}
	return response, nil
}

func TestChecksumFailureDoesNotAdvanceFloor(t *testing.T) {
	u, _ := floorFixture(t, "2.0.0", "verified")
	before, err := fixtureFloor(t, u)
	if err != nil {
		t.Fatal(err)
	}
	u.HTTPClient = &http.Client{Transport: corruptBinaryTransport{}}
	if _, err := u.Update(t.Context()); !errors.Is(err, ErrChecksumMismatch) {
		t.Fatalf("update error = %v, want checksum mismatch", err)
	}
	after, err := fixtureFloor(t, u)
	if err != nil || after != before {
		t.Fatalf("floor after checksum failure = %+v, %v; want %+v", after, err, before)
	}
}

func TestUnwritableFloorPreventsReplacement(t *testing.T) {
	u, _ := floorFixture(t, "2.0.0", "verified")
	if _, err := u.Check(t.Context()); err != nil {
		t.Fatal(err)
	}
	dir := filepath.Dir(u.Executable)
	if err := os.Chmod(dir, 0500); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.Chmod(dir, 0700) })
	probe, err := os.CreateTemp(dir, "write-probe")
	if err == nil {
		_ = probe.Close()
		_ = os.Remove(probe.Name())
		t.Skip("runner can write to a read-only directory")
	}
	if _, err := u.Update(t.Context()); err == nil || !strings.Contains(err.Error(), "persist version floor") {
		t.Fatalf("update error = %v, want floor persistence failure", err)
	}
	if got, _ := os.ReadFile(u.Executable); string(got) != "original" {
		t.Fatalf("binary = %q, want original", got)
	}
}

func TestProtectedPathsRejectUnsafeFiles(t *testing.T) {
	digest := sha256.Sum256([]byte("original"))
	valid, err := json.Marshal(versionFloor{Version: "1.0.0", Digest: hex.EncodeToString(digest[:])})
	if err != nil {
		t.Fatal(err)
	}
	cases := []struct {
		name    string
		setup   func(string) error
		symlink bool
	}{
		{"dangling symlink", func(path string) error { return os.Symlink(path+"-missing", path) }, true},
		{"symlink", func(path string) error {
			target := path + "-target"
			if err := os.WriteFile(target, valid, 0600); err != nil {
				return err
			}
			return os.Symlink(target, path)
		}, true},
		{"fifo", func(path string) error { return unix.Mkfifo(path, 0600) }, false},
		{"directory", func(path string) error { return os.Mkdir(path, 0700) }, false},
		{"writable", func(path string) error {
			if err := os.WriteFile(path, valid, 0600); err != nil {
				return err
			}
			return os.Chmod(path, 0666)
		}, false},
	}
	for _, tc := range cases {
		for _, target := range []string{"floor", "lock"} {
			t.Run(tc.name+"/"+target, func(t *testing.T) {
				u, _ := floorFixture(t, "2.0.0", "verified")
				path := floorPath(u.Executable)
				if target == "lock" {
					path += ".lock"
				}
				if err := tc.setup(path); err != nil {
					t.Fatal(err)
				}
				_, err := u.Update(t.Context())
				if tc.symlink {
					if !errors.Is(err, unix.ELOOP) {
						t.Fatalf("update error = %v, want symlink refusal", err)
					}
				} else if tc.name == "directory" && target == "lock" {
					if !errors.Is(err, unix.EISDIR) {
						t.Fatalf("update error = %v, want directory refusal", err)
					}
				} else if err == nil || !strings.Contains(err.Error(), "unsafe type, permissions or owner") {
					t.Fatalf("update error = %v, want unsafe file refusal", err)
				}
				if got, _ := os.ReadFile(u.Executable); string(got) != "original" {
					t.Fatalf("binary = %q, want original", got)
				}
			})
		}
	}
}

func TestCancellationDuringReplacementCompletesCommittedUpdate(t *testing.T) {
	u, _ := floorFixture(t, "2.0.0", "verified")
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	u.Rename = func(old, new string) error {
		cancel()
		return os.Rename(old, new)
	}
	if _, err := u.Update(ctx); err != nil {
		t.Fatalf("update cancelled during replacement: got %v, want completed commit", err)
	}
	floor, err := fixtureFloor(t, u)
	if err != nil || floor.Version != "2.0.0" {
		t.Fatalf("floor = %+v, %v; want version 2.0.0", floor, err)
	}
	if got, _ := os.ReadFile(u.Executable); string(got) != "verified" {
		t.Fatalf("binary = %q, want verified", got)
	}
}

func TestMissingEnrolledFloorFailsClosed(t *testing.T) {
	u, _ := floorFixture(t, "2.0.0", "verified")
	if _, err := u.Update(t.Context()); err != nil {
		t.Fatal(err)
	}
	markerPath := floorPath(u.Executable) + ".lock"
	marker, err := os.ReadFile(markerPath)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.Remove(floorPath(u.Executable)); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(u.Executable, []byte("original"), 0755); err != nil {
		t.Fatal(err)
	}
	u.APIURL = "invalid://release-lookup-must-not-happen"
	if _, err := u.Update(t.Context()); err == nil || !strings.Contains(err.Error(), "missing its version floor") {
		t.Fatalf("update error = %v, want missing floor", err)
	}
	got, _ := os.ReadFile(u.Executable)
	if string(got) != "original" {
		t.Fatalf("binary = %q, want original", got)
	}
	got, err = os.ReadFile(markerPath)
	if err != nil || string(got) != string(marker) {
		t.Fatalf("marker = %q, %v; want %q", got, err, marker)
	}
}

func TestInterruptedEnrollmentResumes(t *testing.T) {
	for _, stage := range []string{"empty lock", "floor written"} {
		t.Run(stage, func(t *testing.T) {
			u, _ := floorFixture(t, "2.0.0", "verified")
			lock, err := openFloorFile(t.Context(), floorPath(u.Executable)+".lock", true)
			if err != nil {
				t.Fatal(err)
			}
			if err := lock.Close(); err != nil {
				t.Fatal(err)
			}
			if stage == "floor written" {
				digest := sha256.Sum256([]byte("original"))
				if err := writeFloor(t.Context(), floorPath(u.Executable), versionFloor{Version: "1.0.0", Digest: hex.EncodeToString(digest[:])}); err != nil {
					t.Fatal(err)
				}
			}
			if _, err := u.Update(t.Context()); err != nil {
				t.Fatalf("resume enrollment: %v", err)
			}
			marker, err := os.ReadFile(floorPath(u.Executable) + ".lock")
			if err != nil || string(marker) != "1" {
				t.Fatalf("marker = %q, %v; want 1", marker, err)
			}
		})
	}
}

func TestAmbiguousFloorRecordsFailBeforeLookup(t *testing.T) {
	digest := strings.Repeat("a", 64)
	records := []string{
		`{"version":"9.0.0","version":"1.0.0","sha256":"` + digest + `"}`,
		`{"version":"1.0.0","sha256":"` + digest + `","sha256":"` + strings.Repeat("b", 64) + `"}`,
		`{"Version":"1.0.0","sha256":"` + digest + `"}`,
		`{"version":"1.0.0","sha256":"` + digest + `","extra":true}`,
	}
	for _, record := range records {
		t.Run(record, func(t *testing.T) {
			u, _ := floorFixture(t, "2.0.0", "verified")
			path := floorPath(u.Executable)
			if err := os.WriteFile(path, []byte(record), 0600); err != nil {
				t.Fatal(err)
			}
			u.APIURL = "invalid://release-lookup-must-not-happen"
			if _, err := u.Update(t.Context()); err == nil || !strings.Contains(err.Error(), "version floor") {
				t.Fatalf("error = %v, want invalid floor", err)
			}
			got, err := os.ReadFile(path)
			if err != nil || string(got) != record {
				t.Fatalf("floor = %q, %v, want %q", got, err, record)
			}
			got, err = os.ReadFile(u.Executable)
			if err != nil || string(got) != "original" {
				t.Fatalf("binary = %q, %v, want original", got, err)
			}
		})
	}
}

func TestIndependentFloorFixturesUpdateConcurrently(t *testing.T) {
	for _, binary := range []string{"first", "second"} {
		t.Run(binary, func(t *testing.T) {
			t.Parallel()
			u, _ := floorFixture(t, "2.0.0", binary)
			if _, err := u.Update(t.Context()); err != nil {
				t.Fatalf("update: %v", err)
			}
			got, err := os.ReadFile(u.Executable)
			if err != nil || string(got) != binary {
				t.Fatalf("binary = %q, %v, want %q", got, err, binary)
			}
		})
	}
}

func TestEnrollmentSyncFailureMustBeRetriedBeforeUpdate(t *testing.T) {
	u, _ := floorFixture(t, "2.0.0", "verified")
	syncError := errors.New("marker sync failed")
	calls := 0
	u.syncMarker = func(lock *os.File) error {
		calls++
		marker := make([]byte, 1)
		if _, err := lock.ReadAt(marker, 0); err != nil || string(marker) != "1" {
			t.Fatalf("marker during sync = %q, %v; want visible marker", marker, err)
		}
		if calls <= 2 {
			return syncError
		}
		return lock.Sync()
	}
	digest := sha256.Sum256([]byte("original"))
	original, err := json.Marshal(versionFloor{Version: "1.0.0", Digest: hex.EncodeToString(digest[:])})
	if err != nil {
		t.Fatal(err)
	}
	for attempt := 1; attempt <= 2; attempt++ {
		if _, err := u.Update(t.Context()); !errors.Is(err, syncError) {
			t.Fatalf("attempt %d error = %v, want marker sync failure", attempt, err)
		}
		floor, err := os.ReadFile(floorPath(u.Executable))
		if err != nil || string(floor) != string(original) {
			t.Fatalf("attempt %d floor = %q, %v; want %q", attempt, floor, err, original)
		}
		binary, err := os.ReadFile(u.Executable)
		if err != nil || string(binary) != "original" {
			t.Fatalf("attempt %d binary = %q, %v; want original", attempt, binary, err)
		}
		marker, err := os.ReadFile(floorPath(u.Executable) + ".lock")
		if err != nil || string(marker) != "1" {
			t.Fatalf("attempt %d marker = %q, %v; want 1", attempt, marker, err)
		}
	}
	if _, err := u.Update(t.Context()); err != nil {
		t.Fatalf("retry after marker sync recovery: %v", err)
	}
	if calls != 3 {
		t.Fatalf("sync calls = %d, want 3", calls)
	}
	binary, err := os.ReadFile(u.Executable)
	if err != nil || string(binary) != "verified" {
		t.Fatalf("binary = %q, %v; want verified", binary, err)
	}
}
