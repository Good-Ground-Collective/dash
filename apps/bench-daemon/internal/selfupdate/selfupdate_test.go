package selfupdate_test

import (
	"bytes"
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/releasetest"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/selfupdate"
)

const (
	oldBinary = "old binary"
	newBinary = "new binary"
	asset     = "bench-daemon-linux-amd64"
)

var signer = mustSigner()

func mustSigner() *releasetest.Signer {
	generated, err := releasetest.NewSigner()
	if err != nil {
		panic(err)
	}
	return generated
}

func release(tag, content string) releasetest.Release {
	return releasetest.Release{
		Tag:      tag,
		Binaries: map[string]string{asset: content, "bench-daemon-darwin-arm64": "other"},
		SignWith: signer,
	}
}

type setup struct {
	updater *selfupdate.Updater
	binary  string
	state   string
	out     *bytes.Buffer
}

func newSetup(t *testing.T, current string, server *releasetest.Server) setup {
	t.Helper()

	dir := t.TempDir()
	binary := filepath.Join(dir, "bench-daemon")
	if err := os.WriteFile(binary, []byte(oldBinary), 0o755); err != nil {
		t.Fatalf("write binary: %v", err)
	}
	out := &bytes.Buffer{}
	state := filepath.Join(dir, "state", "update-check.json")
	return setup{
		updater: &selfupdate.Updater{
			Current:    current,
			OS:         "linux",
			Arch:       "amd64",
			Repo:       releasetest.Repo,
			APIURL:     server.URL,
			SigningKey: signer.PublicKeyLine(),
			Executable: binary,
			StatePath:  state,
			Out:        out,
		},
		binary: binary,
		state:  state,
		out:    out,
	}
}

func (s setup) binaryContent(t *testing.T) string {
	t.Helper()

	content, err := os.ReadFile(s.binary)
	if err != nil {
		t.Fatalf("read binary: %v", err)
	}
	return string(content)
}

func (s setup) leftovers(t *testing.T) []string {
	t.Helper()

	entries, err := os.ReadDir(filepath.Dir(s.binary))
	if err != nil {
		t.Fatalf("read dir: %v", err)
	}
	var names []string
	for _, entry := range entries {
		if entry.Name() != "bench-daemon" && entry.Name() != "state" {
			names = append(names, entry.Name())
		}
	}
	return names
}

func TestUpdateInstallsANewerRelease(t *testing.T) {
	server := releasetest.New(t,
		release("bench-daemon-v0.1.0", "ancient"),
		release("bench-daemon-v0.2.0", newBinary),
		release("v9.0.0", "root release of another app"),
		releasetest.Release{Tag: "bench-daemon-v0.3.0", Prerelease: true, Binaries: map[string]string{asset: "pre"}},
	)
	s := newSetup(t, "0.1.0", server)

	check, err := s.updater.Update(t.Context())
	if err != nil {
		t.Fatalf("Update() failed: %v", err)
	}

	if check.Outcome != selfupdate.OutcomeUpdated || check.Latest != "0.2.0" {
		t.Errorf("Update() = %+v, want updated to 0.2.0", check)
	}
	if got := s.binaryContent(t); got != newBinary {
		t.Errorf("binary = %q, want %q", got, newBinary)
	}
	info, err := os.Stat(s.binary)
	if err != nil || info.Mode().Perm() != 0o755 {
		t.Errorf("binary mode = %v (%v), want 0755", info.Mode(), err)
	}
	recorded, found, err := selfupdate.LastCheck(s.state)
	if err != nil || !found || recorded.Outcome != selfupdate.OutcomeUpdated {
		t.Errorf("LastCheck() = %+v, %v, %v, want the update recorded", recorded, found, err)
	}
}

func TestUpdateFindsTheOnlyBenchDaemonReleaseOnALaterPage(t *testing.T) {
	server := releasetest.NewPaged(t, 1,
		release("v9.0.0", "root release of another app"),
		release("bench-daemon-v0.2.0", newBinary),
	)
	s := newSetup(t, "0.1.0", server)

	check, err := s.updater.Update(t.Context())
	if err != nil {
		t.Fatalf("Update() failed: %v", err)
	}

	if check.Outcome != selfupdate.OutcomeUpdated || check.Latest != "0.2.0" {
		t.Errorf("Update() = %+v, want updated to 0.2.0", check)
	}
	if got := s.binaryContent(t); got != newBinary {
		t.Errorf("binary = %q, want %q", got, newBinary)
	}
}

func TestUpdateLeavesTheBinaryAloneWhenAlreadyCurrent(t *testing.T) {
	tests := []struct {
		name    string
		current string
	}{
		{name: "the same release", current: "0.2.0"},
		{name: "a build newer than the release", current: "0.3.0"},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			s := newSetup(t, test.current, releasetest.New(t, release("bench-daemon-v0.2.0", newBinary)))

			check, err := s.updater.Update(t.Context())
			if err != nil {
				t.Fatalf("Update() failed: %v", err)
			}

			if check.Outcome != selfupdate.OutcomeCurrent {
				t.Errorf("Update() outcome = %q, want %q", check.Outcome, selfupdate.OutcomeCurrent)
			}
			if got := s.binaryContent(t); got != oldBinary {
				t.Errorf("binary = %q, want it untouched", got)
			}
		})
	}
}

func TestCheckReportsANewerReleaseWithoutInstallingIt(t *testing.T) {
	s := newSetup(t, "0.1.0", releasetest.New(t, release("bench-daemon-v0.2.0", newBinary)))

	check, err := s.updater.Check(t.Context())
	if err != nil {
		t.Fatalf("Check() failed: %v", err)
	}

	if check.Outcome != selfupdate.OutcomeAvailable || check.Latest != "0.2.0" {
		t.Errorf("Check() = %+v, want 0.2.0 available", check)
	}
	if got := s.binaryContent(t); got != oldBinary {
		t.Errorf("binary = %q, want it untouched", got)
	}
}

func TestUpdateRefusesADownloadThatFailsItsChecksum(t *testing.T) {
	bad := release("bench-daemon-v0.2.0", newBinary)
	bad.Checksums = map[string]string{asset: strings.Repeat("0", 64)}
	s := newSetup(t, "0.1.0", releasetest.New(t, bad))

	check, err := s.updater.Update(t.Context())

	if !errors.Is(err, selfupdate.ErrChecksumMismatch) {
		t.Fatalf("Update() error = %v, want %v", err, selfupdate.ErrChecksumMismatch)
	}
	if got := s.binaryContent(t); got != oldBinary {
		t.Errorf("binary = %q, want the old one kept", got)
	}
	if diff := cmp.Diff([]string(nil), s.leftovers(t)); diff != "" {
		t.Errorf("files left beside the binary (-want +got):\n%s", diff)
	}
	if check.Outcome != selfupdate.OutcomeFailed {
		t.Errorf("Update() outcome = %q, want %q", check.Outcome, selfupdate.OutcomeFailed)
	}
	recorded, _, _ := selfupdate.LastCheck(s.state)
	if recorded.Outcome != selfupdate.OutcomeFailed || !strings.Contains(recorded.Error, "checksum mismatch") {
		t.Errorf("recorded check = %+v, want the checksum failure", recorded)
	}
}

func TestUpdateRefusesAReleaseMissingAnAsset(t *testing.T) {
	noBinary := releasetest.Release{Tag: "bench-daemon-v0.2.0", Binaries: map[string]string{"bench-daemon-darwin-arm64": "other"}}
	noChecksums := release("bench-daemon-v0.2.0", newBinary)
	noChecksums.NoChecksums = true
	tests := []struct {
		name    string
		release releasetest.Release
	}{
		{name: "binary for this platform", release: noBinary},
		{name: "checksums.txt", release: noChecksums},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			s := newSetup(t, "0.1.0", releasetest.New(t, test.release))

			_, err := s.updater.Update(t.Context())

			if !errors.Is(err, selfupdate.ErrAssetMissing) {
				t.Fatalf("Update() error = %v, want %v", err, selfupdate.ErrAssetMissing)
			}
			if got := s.binaryContent(t); got != oldBinary {
				t.Errorf("binary = %q, want the old one kept", got)
			}
		})
	}
}

func TestUpdateKeepsTheOldBinaryWhenTheSwapFails(t *testing.T) {
	s := newSetup(t, "0.1.0", releasetest.New(t, release("bench-daemon-v0.2.0", newBinary)))
	boom := errors.New("rename refused")
	s.updater.Rename = func(string, string) error { return boom }

	_, err := s.updater.Update(t.Context())

	if !errors.Is(err, boom) {
		t.Fatalf("Update() error = %v, want %v", err, boom)
	}
	if got := s.binaryContent(t); got != oldBinary {
		t.Errorf("binary = %q, want the old one runnable", got)
	}
	if diff := cmp.Diff([]string(nil), s.leftovers(t)); diff != "" {
		t.Errorf("files left beside the binary (-want +got):\n%s", diff)
	}
}

func TestUpdateRefusesADevelopmentBuild(t *testing.T) {
	for _, current := range []string{"dev", "0.2.0-rc1", ""} {
		t.Run(current, func(t *testing.T) {
			s := newSetup(t, current, releasetest.New(t, release("bench-daemon-v0.2.0", newBinary)))

			_, err := s.updater.Update(t.Context())

			if !errors.Is(err, selfupdate.ErrDevelopmentBuild) {
				t.Errorf("Update() error = %v, want %v", err, selfupdate.ErrDevelopmentBuild)
			}
			if got := s.binaryContent(t); got != oldBinary {
				t.Errorf("binary = %q, want it untouched", got)
			}
		})
	}
}

func TestWatchInstallsANewerReleaseAndSaysSo(t *testing.T) {
	s := newSetup(t, "0.1.0", releasetest.New(t, release("bench-daemon-v0.2.0", newBinary)))
	s.updater.InitialDelay = time.Millisecond

	if !s.updater.Watch(t.Context()) {
		t.Fatal("Watch() = false, want true after an update")
	}

	if got := s.binaryContent(t); got != newBinary {
		t.Errorf("binary = %q, want %q", got, newBinary)
	}
}

func TestWatchKeepsGoingAfterAFailedCheckUntilStopped(t *testing.T) {
	bad := release("bench-daemon-v0.2.0", newBinary)
	bad.Checksums = map[string]string{asset: strings.Repeat("0", 64)}
	s := newSetup(t, "0.1.0", releasetest.New(t, bad))
	s.updater.InitialDelay = time.Millisecond
	s.updater.Interval = 5 * time.Millisecond
	watchCtx, stop := context.WithTimeout(t.Context(), 150*time.Millisecond)
	defer stop()

	if updated := s.updater.Watch(watchCtx); updated {
		t.Error("Watch() = true, want false when every check fails")
	}
	if !strings.Contains(s.out.String(), "Update check failed, keeping version 0.1.0") {
		t.Errorf("output = %q, want the refusal logged", s.out.String())
	}
	if got := s.binaryContent(t); got != oldBinary {
		t.Errorf("binary = %q, want the old one kept", got)
	}
}

func TestParseVersion(t *testing.T) {
	tests := []struct {
		text string
		want selfupdate.Version
		ok   bool
	}{
		{text: "1.2.3", want: selfupdate.Version{1, 2, 3}, ok: true},
		{text: "v10.0.1", want: selfupdate.Version{10, 0, 1}, ok: true},
		{text: "dev"},
		{text: "1.2"},
		{text: "1.2.3-rc1"},
		{text: "01.2.3"},
	}
	for _, test := range tests {
		t.Run(test.text, func(t *testing.T) {
			got, ok := selfupdate.ParseVersion(test.text)

			if got != test.want || ok != test.ok {
				t.Errorf("ParseVersion(%q) = %v, %v, want %v, %v", test.text, got, ok, test.want, test.ok)
			}
		})
	}
}
