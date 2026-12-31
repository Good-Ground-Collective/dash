package tasks_test

import (
	"io/fs"
	"os"
	"path/filepath"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/atomicfile"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/runnerbundle"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
)

// runnerIndex is where SharedFolders answers the place of the unpacked runner.
const runnerIndex = 2

// benchFolders answers the shared folders of a bench under root, and the place
// each makes its folders in, in the same order.
func benchFolders(t *testing.T, root string) ([]sandbox.SharedFolder, []string) {
	t.Helper()

	shared := tasks.SharedFolders(
		filepath.Join(root, "tasks"), filepath.Join(root, "runs"), runnerbundle.SharedFolder(root),
		root, filepath.Join(root, "dash"))
	return shared, []string{
		filepath.Join(root, "tasks"), filepath.Join(root, "runs"), filepath.Join(root, "runner"),
		tasks.BoxedTokenFolders(root), filepath.Join(root, "dash", "mission-config"),
	}
}

// wantEmpty fails the test when a place holds anything or cannot be listed.
func wantEmpty(t *testing.T, places []string) {
	t.Helper()

	for _, place := range places {
		entries, err := os.ReadDir(place)
		if err != nil || len(entries) != 0 {
			t.Errorf("%s holds %v (%v), want nothing", place, entries, err)
		}
	}
}

// unpackedMode is the mode of the folder an unpacked runner is written into.
func unpackedMode(t *testing.T) fs.FileMode {
	t.Helper()

	script := filepath.Join(t.TempDir(), "runner", "hash", "main.mjs")
	if err := atomicfile.Write(script, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	folder, err := os.Stat(filepath.Dir(script))
	if err != nil {
		t.Fatal(err)
	}
	return folder.Mode().Perm()
}

func TestSharedFoldersMakeTestFoldersAsARunsAreMade(t *testing.T) {
	shared, places := benchFolders(t, t.TempDir())
	if len(shared) != len(places) {
		t.Fatalf("SharedFolders() = %d places, want %d", len(shared), len(places))
	}

	var removals []func()
	for i, folder := range shared {
		dir, remove, err := folder.MakeTestFolder()
		if err != nil {
			t.Fatal(err)
		}
		removals = append(removals, remove)

		made, err := os.Stat(dir)
		if err != nil {
			t.Fatal(err)
		}
		mode := fs.FileMode(0o700)
		if i == runnerIndex {
			mode = unpackedMode(t)
		}
		if filepath.Dir(dir) != places[i] || made.Mode().Perm() != mode {
			t.Errorf("made %s of mode %o, want a folder of mode %o in %s", dir, made.Mode().Perm(), mode, places[i])
		}
		place, err := os.Stat(places[i])
		if err != nil {
			t.Fatal(err)
		}
		if place.Mode().Perm() != mode {
			t.Errorf("%s has mode %o, want %o", places[i], place.Mode().Perm(), mode)
		}
		if readOnly := i >= 2; folder.ReadOnly != readOnly {
			t.Errorf("%s read-only = %t, want %t", places[i], folder.ReadOnly, readOnly)
		}
	}

	for _, remove := range removals {
		remove()
	}
	wantEmpty(t, places)
}
