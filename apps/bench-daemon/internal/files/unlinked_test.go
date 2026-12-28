package files_test

import (
	"errors"
	"os"
	"path/filepath"
	"syscall"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/files"
)

func TestConfinedFollowsNoLinkToWhatIsInAnOutbox(t *testing.T) {
	cases := []struct {
		name, link, target, read string
	}{
		{"a linked file", "s/outbox/a.json", "../../other/outbox/a.json", "s/outbox/a.json"},
		{"a linked outbox", "s/outbox", "../other/outbox", "s/outbox/a.json"},
		{"a linked session folder", "s", "other", "s/outbox/a.json"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			dir := t.TempDir()
			theirs := filepath.Join(dir, "other", "outbox")
			link := filepath.Join(dir, filepath.FromSlash(tc.link))
			if err := errors.Join(
				os.MkdirAll(theirs, 0o700), os.WriteFile(filepath.Join(theirs, "a.json"), []byte("{}"), 0o600),
				os.MkdirAll(filepath.Dir(link), 0o700), os.Symlink(tc.target, link),
			); err != nil {
				t.Fatal(err)
			}
			confined, err := files.OpenConfined(dir)
			if err != nil {
				t.Fatal(err)
			}
			defer func() { _ = confined.Close() }()
			path := filepath.Join(dir, filepath.FromSlash(tc.read))

			_, readErr := confined.ReadFile(path)
			_, statErr := confined.Stat(path)

			if !errors.Is(readErr, files.ErrLinked) || !errors.Is(statErr, files.ErrLinked) {
				t.Errorf("ReadFile() = %v, Stat() = %v; want ErrLinked", readErr, statErr)
			}
			if _, err := confined.ReadFile(filepath.Join(theirs, "a.json")); err != nil {
				t.Errorf("ReadFile() of the file itself = %v, want it read", err)
			}
		})
	}
}

func TestConfinedDoesNotWaitOnAFIFOInAnOutbox(t *testing.T) {
	dir := t.TempDir()
	outbox := filepath.Join(dir, "outbox")
	if err := errors.Join(os.Mkdir(outbox, 0o700), syscall.Mkfifo(filepath.Join(outbox, "a.json"), 0o600)); err != nil {
		t.Fatal(err)
	}
	confined, err := files.OpenConfined(dir)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = confined.Close() }()

	if _, err := confined.ReadFile(filepath.Join(outbox, "a.json")); !errors.Is(err, files.ErrNotRegular) {
		t.Errorf("ReadFile(fifo) = %v, want ErrNotRegular", err)
	}
}
