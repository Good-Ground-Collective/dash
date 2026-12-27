package files_test

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"syscall"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/files"
)

// planted is a confined folder with a file beside it that links inside point to.
func planted(t *testing.T) (confined *files.Confined, inside, outside string) {
	t.Helper()

	base := t.TempDir()
	inside, outside = filepath.Join(base, "run"), filepath.Join(base, "outside")
	for _, dir := range []string{inside, outside} {
		if err := os.Mkdir(dir, 0o700); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.WriteFile(filepath.Join(outside, "secret"), []byte("not the run's"), 0o600); err != nil {
		t.Fatal(err)
	}
	confined, err := files.OpenConfined(inside)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = confined.Close() })
	return confined, inside, outside
}

func TestConfinedNeverFollowsALinkOutOfTheFolder(t *testing.T) {
	confined, inside, outside := planted(t)
	for name, target := range map[string]string{"absolute": outside, "relative": "../outside"} {
		if err := os.Symlink(target, filepath.Join(inside, name)); err != nil {
			t.Fatal(err)
		}
	}

	for _, link := range []string{"absolute", "relative"} {
		secret := filepath.Join(inside, link, "secret")
		operations := map[string]error{}
		_, operations["read"] = confined.ReadFile(secret)
		_, operations["list"] = confined.ReadDir(filepath.Join(inside, link))
		operations["write"] = confined.Write(filepath.Join(inside, link, "planted"), []byte("x"), 0o600)
		operations["create"] = confined.Create(filepath.Join(inside, link, "created"), 0o600)
		operations["remove"] = confined.Remove(secret)
		operations["rename"] = confined.Rename(secret, filepath.Join(inside, "taken"))
		for operation, err := range operations {
			if err == nil {
				t.Errorf("%s through the %s link succeeded, want it refused", operation, link)
			}
		}
	}

	entries, err := os.ReadDir(outside)
	if err != nil || len(entries) != 1 {
		t.Errorf("outside holds %v, %v; want only the secret", entries, err)
	}
}

func TestConfinedRefusesAPathOutsideTheFolder(t *testing.T) {
	confined, _, outside := planted(t)

	if _, err := confined.ReadFile(filepath.Join(outside, "secret")); !errors.Is(err, files.ErrOutside) {
		t.Errorf("ReadFile() = %v, want ErrOutside", err)
	}
}

func TestConfinedReadsNeitherAFIFONorAnOversizedFile(t *testing.T) {
	confined, inside, _ := planted(t)
	fifo, large := filepath.Join(inside, "fifo"), filepath.Join(inside, "large")
	if err := syscall.Mkfifo(fifo, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(large, make([]byte, files.MaxFileBytes+1), 0o600); err != nil {
		t.Fatal(err)
	}

	if _, err := confined.ReadFile(fifo); !errors.Is(err, files.ErrNotRegular) {
		t.Errorf("ReadFile(fifo) = %v, want ErrNotRegular", err)
	}
	if _, err := confined.Open(fifo); !errors.Is(err, files.ErrNotRegular) {
		t.Errorf("Open(fifo) = %v, want ErrNotRegular", err)
	}
	if _, err := confined.ReadDir(fifo); err == nil {
		t.Error("ReadDir(fifo) succeeded, want an error")
	}
	if _, err := confined.ReadFile(large); !errors.Is(err, files.ErrTooLarge) {
		t.Errorf("ReadFile(large) = %v, want ErrTooLarge", err)
	}
}

func TestConfinedWriteReplacesALinkAndDoesNotRecreateARemovedFolder(t *testing.T) {
	confined, inside, outside := planted(t)
	target := filepath.Join(inside, "answer")
	if err := os.Symlink(filepath.Join(outside, "secret"), target); err != nil {
		t.Fatal(err)
	}

	if err := confined.Write(target, []byte("answer"), 0o600); err != nil {
		t.Fatal(err)
	}
	if got, err := os.ReadFile(filepath.Join(outside, "secret")); err != nil || string(got) != "not the run's" {
		t.Errorf("secret = %q, %v; want it untouched", got, err)
	}

	if err := os.RemoveAll(inside); err != nil {
		t.Fatal(err)
	}
	if err := confined.Write(filepath.Join(inside, "inbox", "answer"), []byte("late"), 0o600); err == nil {
		t.Error("Write() into a removed folder succeeded")
	}
	if _, err := os.Stat(inside); !errors.Is(err, fs.ErrNotExist) {
		t.Errorf("Stat() = %v, want the folder still gone", err)
	}
}

func TestOpenConfinedRefusesAnythingButAFolderOfItsOwn(t *testing.T) {
	_, inside, outside := planted(t)
	base := filepath.Dir(inside)
	file, fifo := filepath.Join(base, "file"), filepath.Join(base, "fifo")
	if err := os.WriteFile(file, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := syscall.Mkfifo(fifo, 0o600); err != nil {
		t.Fatal(err)
	}
	planted := map[string]string{"absolute": outside, "relative": "outside", "dangling": "nowhere", "loop": "loop"}
	for name, target := range planted {
		if err := os.Symlink(target, filepath.Join(base, name)); err != nil {
			t.Fatal(err)
		}
	}

	for _, name := range []string{"absolute", "relative", "dangling", "loop", "file", "fifo"} {
		if _, err := files.OpenConfined(filepath.Join(base, name)); !errors.Is(err, files.ErrNotFolder) {
			t.Errorf("OpenConfined(%s) = %v, want ErrNotFolder", name, err)
		}
	}
	if _, err := files.OpenConfined(filepath.Join(base, "missing")); !errors.Is(err, fs.ErrNotExist) {
		t.Errorf("OpenConfined(missing) = %v, want ErrNotExist", err)
	}
}

// TestOpenConfinedNeverOpensALinkSwappedInAfterItLooked opens a folder while it
// is swapped with a link again and again, so some opens fall between the look
// and the open.
func TestOpenConfinedNeverOpensALinkSwappedInAfterItLooked(t *testing.T) {
	_, inside, _ := planted(t)
	link, aside := inside+"-link", inside+"-aside"
	if err := os.Symlink("outside", link); err != nil {
		t.Fatal(err)
	}

	stop, swapped := make(chan struct{}), make(chan error, 1)
	go func() {
		for {
			select {
			case <-stop:
				swapped <- nil
				return
			default:
			}
			if err := errors.Join(
				os.Rename(inside, aside), os.Rename(link, inside),
				os.Rename(inside, link), os.Rename(aside, inside),
			); err != nil {
				swapped <- err
				return
			}
		}
	}()

	for range 20_000 {
		confined, err := files.OpenConfined(inside)
		if err != nil {
			continue
		}
		if _, err := confined.Stat(filepath.Join(inside, "secret")); err == nil {
			t.Error("opened the folder the link points to")
		}
		_ = confined.Close()
		if t.Failed() {
			break
		}
	}
	close(stop)
	if err := <-swapped; err != nil {
		t.Fatal(err)
	}
}

func TestCheckFolderAcceptsOnlyFoldersReachedWithoutALink(t *testing.T) {
	confined, inside, _ := planted(t)
	if err := os.MkdirAll(filepath.Join(inside, "real", "session"), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(inside, "file"), nil, 0o600); err != nil {
		t.Fatal(err)
	}
	for name, target := range map[string]string{"within": "real", "out": "../outside"} {
		if err := os.Symlink(target, filepath.Join(inside, name)); err != nil {
			t.Fatal(err)
		}
	}

	tests := map[string]error{
		"real/session":   nil,
		"real/missing":   fs.ErrNotExist,
		"within/session": files.ErrNotFolder,
		"out":            files.ErrNotFolder,
		"out/session":    files.ErrNotFolder,
		"file":           files.ErrNotFolder,
		"file/session":   files.ErrNotFolder,
	}
	for name, want := range tests {
		if err := confined.CheckFolder(filepath.Join(inside, name)); !errors.Is(err, want) {
			t.Errorf("CheckFolder(%s) = %v, want %v", name, err, want)
		}
	}
}
