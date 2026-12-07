package selfupdate

import (
	"context"
	"crypto/mldsa"
	"crypto/rand"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/releasetest"
	"golang.org/x/sys/unix"
)

func floorFixture(t *testing.T, version, binary string) (*Updater, func(string, string)) {
	t.Helper()
	ssh, err := releasetest.NewSigner()
	if err != nil {
		t.Fatal(err)
	}
	key, err := mldsa.GenerateKey(mldsa.MLDSA65())
	if err != nil {
		t.Fatal(err)
	}
	previous := pinnedMLDSA65Key
	pinnedMLDSA65Key = key.PublicKey().Bytes()
	t.Cleanup(func() { pinnedMLDSA65Key = previous })
	path := filepath.Join(t.TempDir(), "bench-daemon")
	if err := os.WriteFile(path, []byte("original"), 0755); err != nil {
		t.Fatal(err)
	}
	u := &Updater{Current: "1.0.0", OS: "linux", Arch: "amd64", Repo: releasetest.Repo, SigningKey: ssh.PublicKeyLine(), Executable: path}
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

type observedWaitContext struct {
	context.Context
	waiting chan struct{}
	once    sync.Once
}

func (c *observedWaitContext) Done() <-chan struct{} {
	c.once.Do(func() { close(c.waiting) })
	return c.Context.Done()
}

func TestConcurrentStaleUpdaterCannotReplaceNewerVersion(t *testing.T) {
	u, setRelease := floorFixture(t, "2.0.0", "newer")
	older := *u
	setRelease("1.5.0", "older")
	older.APIURL, u.APIURL = u.APIURL, older.APIURL
	entered, proceed := make(chan struct{}), make(chan struct{})
	u.Rename = func(old, new string) error { close(entered); <-proceed; return os.Rename(old, new) }
	first := make(chan error, 1)
	go func() { _, err := u.Update(t.Context()); first <- err }()
	<-entered
	lock, err := openFloorFile(t.Context(), floorPath(u.Executable)+".lock", true)
	if err != nil {
		close(proceed)
		t.Fatal(err)
	}
	defer func() { _ = lock.Close() }()
	if err := unix.Flock(int(lock.Fd()), unix.LOCK_EX|unix.LOCK_NB); !errors.Is(err, unix.EWOULDBLOCK) && !errors.Is(err, unix.EAGAIN) {
		if err == nil {
			_ = unix.Flock(int(lock.Fd()), unix.LOCK_UN)
		}
		close(proceed)
		t.Fatalf("probe lock error = %v, want contention", err)
	}
	cancelCtx, cancel := context.WithCancel(t.Context())
	observed := &observedWaitContext{Context: cancelCtx, waiting: make(chan struct{})}
	second := make(chan error, 1)
	go func() { _, err := older.Update(observed); second <- err }()
	<-observed.waiting
	cancel()
	if err := <-second; !errors.Is(err, context.Canceled) {
		close(proceed)
		t.Fatalf("contending update error = %v, want context cancellation", err)
	}
	close(proceed)
	if err := <-first; err != nil {
		t.Fatalf("newer update: %v", err)
	}
	if _, err := older.Update(t.Context()); err == nil {
		t.Fatal("stale update succeeded")
	}
	if got, _ := os.ReadFile(u.Executable); string(got) != "newer" {
		t.Fatalf("binary = %q, want newer", got)
	}
}

func TestFloorCannotAdvanceWithoutVerifiedArtifact(t *testing.T) {
	u, _ := floorFixture(t, "2.0.0", "verified")
	floor, err := readFloor(t.Context(), u.Executable, Version{1, 0, 0})
	if err != nil {
		t.Fatal(err)
	}
	u.SigningKey = "invalid"
	if _, err := u.Update(t.Context()); err == nil {
		t.Fatal("invalid signature accepted")
	}
	got, err := readFloor(t.Context(), u.Executable, Version{1, 0, 0})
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
	before, err := readFloor(t.Context(), u.Executable, Version{1, 0, 0})
	if err != nil {
		t.Fatal(err)
	}
	u.HTTPClient = &http.Client{Transport: corruptBinaryTransport{}}
	if _, err := u.Update(t.Context()); !errors.Is(err, ErrChecksumMismatch) {
		t.Fatalf("update error = %v, want checksum mismatch", err)
	}
	after, err := readFloor(t.Context(), u.Executable, Version{1, 0, 0})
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
	if _, err := u.Update(t.Context()); err == nil {
		t.Fatal("update succeeded without persisting its reservation")
	}
	if got, _ := os.ReadFile(u.Executable); string(got) != "original" {
		t.Fatalf("binary = %q, want original", got)
	}
}

func TestProtectedPathsRejectUnsafeFiles(t *testing.T) {
	for _, kind := range []string{"dangling symlink", "symlink", "fifo", "directory", "writable"} {
		for _, target := range []string{"floor", "lock"} {
			t.Run(kind+"/"+target, func(t *testing.T) {
				u, _ := floorFixture(t, "2.0.0", "verified")
				path := floorPath(u.Executable)
				if target == "lock" {
					path += ".lock"
				}
				switch kind {
				case "dangling symlink":
					if err := os.Symlink(path+"-missing", path); err != nil {
						t.Fatal(err)
					}
				case "symlink":
					if err := os.Symlink(u.Executable, path); err != nil {
						t.Fatal(err)
					}
				case "fifo":
					if err := unix.Mkfifo(path, 0600); err != nil {
						t.Fatal(err)
					}
				case "directory":
					if err := os.Mkdir(path, 0700); err != nil {
						t.Fatal(err)
					}
				case "writable":
					if err := os.WriteFile(path, []byte("{}"), 0666); err != nil {
						t.Fatal(err)
					}
					if err := os.Chmod(path, 0666); err != nil {
						t.Fatal(err)
					}
				}
				if _, err := u.Update(t.Context()); err == nil {
					t.Fatal("unsafe protected path accepted")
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
	floor, err := readFloor(t.Context(), u.Executable, Version{1, 0, 0})
	if err != nil || floor.Version != "2.0.0" {
		t.Fatalf("floor = %+v, %v; want version 2.0.0", floor, err)
	}
	if got, _ := os.ReadFile(u.Executable); string(got) != "verified" {
		t.Fatalf("binary = %q, want verified", got)
	}
}
