package files_test

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/files"
)

func TestOpenSubfolderFollowsNoLinkOnTheWay(t *testing.T) {
	dir := t.TempDir()
	for _, folder := range []string{"session/services", "elsewhere/services"} {
		if err := os.MkdirAll(filepath.Join(dir, folder), 0o700); err != nil {
			t.Fatal(err)
		}
	}
	if err := errors.Join(
		os.Symlink("elsewhere", filepath.Join(dir, "linked")),
		os.Symlink(t.TempDir(), filepath.Join(dir, "out")),
		os.WriteFile(filepath.Join(dir, "file"), nil, 0o600),
	); err != nil {
		t.Fatal(err)
	}
	confined, err := files.OpenConfined(dir)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = confined.Close() }()

	for _, name := range []string{"linked/services", "linked", "out", "file"} {
		if opened, err := confined.OpenSubfolder(filepath.Join(dir, name)); !errors.Is(err, files.ErrNotFolder) {
			t.Errorf("OpenSubfolder(%q) = %v, %v, want ErrNotFolder", name, opened, err)
		}
	}
	if _, err := confined.OpenSubfolder(filepath.Join(dir, "session", "none")); !errors.Is(err, fs.ErrNotExist) {
		t.Errorf("OpenSubfolder() of a missing folder = %v, want ErrNotExist", err)
	}
	if _, err := confined.OpenSubfolder(t.TempDir()); !errors.Is(err, files.ErrOutside) {
		t.Errorf("OpenSubfolder() of a folder outside = %v, want ErrOutside", err)
	}
}

func TestOpenSubfolderKeepsTheFolderWhenALinkIsPutInItsPlace(t *testing.T) {
	dir, outside := t.TempDir(), t.TempDir()
	services := filepath.Join(dir, "session", "services")
	if err := os.MkdirAll(services, 0o700); err != nil {
		t.Fatal(err)
	}
	confined, err := files.OpenConfined(dir)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = confined.Close() }()
	opened, err := confined.OpenSubfolder(services)
	if err != nil {
		t.Fatalf("OpenSubfolder() failed: %v", err)
	}
	defer func() { _ = opened.Close() }()
	aside := filepath.Join(dir, "aside")
	if err := errors.Join(os.Rename(services, aside), os.Symlink(outside, services)); err != nil {
		t.Fatal(err)
	}

	if err := opened.Write(filepath.Join(services, "reply.json"), []byte("{}"), 0o600); err != nil {
		t.Fatalf("Write() failed: %v", err)
	}

	if _, err := os.Stat(filepath.Join(aside, "reply.json")); err != nil {
		t.Errorf("the reply is not in the folder that was opened: %v", err)
	}
	if entries, err := os.ReadDir(outside); err != nil || len(entries) != 0 {
		t.Errorf("outside = %v, %v, want nothing written there", entries, err)
	}
}
