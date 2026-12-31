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

// tokenPlace is where the token folders of runs are made under the root given
// for them, tokenPlaceMode the mode a run leaves it in and tokenIndex where
// SharedFolders answers it.
const (
	runnerIndex    = 2
	tokenIndex     = 3
	tokenPlace     = "mailbox/.tasks"
	tokenPlaceMode = fs.FileMode(0o300)
)

// benchFolders answers the shared folders of a bench under root, and the place
// each makes its folders in, in the same order.
func benchFolders(t *testing.T, root string) ([]sandbox.SharedFolder, []string) {
	t.Helper()

	t.Cleanup(func() { _ = os.Chmod(filepath.Join(root, tokenPlace), 0o700) })
	shared := tasks.SharedFolders(
		filepath.Join(root, "tasks"), filepath.Join(root, "runs"), runnerbundle.SharedFolder(root),
		filepath.Join(root, "mailbox"), filepath.Join(root, "dash"))
	var places []string
	for _, place := range []string{"tasks", "runs", "runner", tokenPlace, "dash/mission-config"} {
		places = append(places, filepath.Join(root, place))
	}
	return shared, places
}

// wantEmpty fails the test when a place holds anything, looking into one that
// cannot be listed and then giving it its mode back.
func wantEmpty(t *testing.T, places []string) {
	t.Helper()

	for _, place := range places {
		info, err := os.Stat(place)
		if err != nil {
			t.Fatal(err)
		}
		if err := os.Chmod(place, 0o700); err != nil {
			t.Fatal(err)
		}
		entries, err := os.ReadDir(place)
		if err != nil || len(entries) != 0 {
			t.Errorf("%s holds %v (%v), want nothing", place, entries, err)
		}
		if err := os.Chmod(place, info.Mode().Perm()); err != nil {
			t.Fatal(err)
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
		mode, want := fs.FileMode(0o700), fs.FileMode(0o700)
		if i == tokenIndex {
			want = tokenPlaceMode
		}
		if i == runnerIndex {
			mode = unpackedMode(t)
			want = mode
		}
		if filepath.Dir(dir) != places[i] || made.Mode().Perm() != mode {
			t.Errorf("made %s of mode %o, want a folder of mode %o in %s", dir, made.Mode().Perm(), mode, places[i])
		}
		place, err := os.Stat(places[i])
		if err != nil {
			t.Fatal(err)
		}
		if place.Mode().Perm() != want {
			t.Errorf("%s has mode %o, want %o", places[i], place.Mode().Perm(), want)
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
