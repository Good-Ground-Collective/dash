package sandbox_test

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/runnerbundle"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/toolchain"
)

// TestCheckFoldersMountsOnlyWhatItsSourceGives has an engine that is not given
// the mailbox root, from which no run in a container is given a folder.
func TestCheckFoldersMountsOnlyWhatItsSourceGives(t *testing.T) {
	b := newFolderBench(t)
	root := t.TempDir()
	state, hooks := filepath.Join(root, "state"), filepath.Join(root, "hooks")
	b.unshared = filepath.Join(root, "mailbox")
	b.builder.Folders = tasks.SharedFolders(
		filepath.Join(state, "tasks"), filepath.Join(state, "runs"), runnerbundle.SharedFolder(state), state, hooks)
	var mounted []string
	b.during = func(mounts []docker.Mount) {
		for _, mount := range mounts {
			mounted = append(mounted, mount.Source)
		}
	}

	if err := b.check(t); err != nil {
		t.Fatalf("CheckFolders() = %v, want nil", err)
	}

	for _, source := range mounted {
		if !strings.HasPrefix(source, state+string(filepath.Separator)) && !strings.HasPrefix(source, hooks+string(filepath.Separator)) {
			t.Errorf("mounted %s, which is under neither folder given", source)
		}
	}
	if len(mounted) != 5 {
		t.Errorf("mounted %v, want one folder of each place", mounted)
	}
}

func TestCheckFoldersSaysWhenATestFolderCannotBeMade(t *testing.T) {
	b := newFolderBench(t)
	if err := os.WriteFile(b.dirs[4], nil, 0o600); err != nil {
		t.Fatal(err)
	}

	if err := b.check(t); !errors.Is(err, toolchain.ErrNoTestFolder) || b.started() != 0 {
		t.Errorf("CheckFolders() = %v after %d containers, want ErrNoTestFolder and none", err, b.started())
	}

	if err := os.Remove(b.dirs[4]); err != nil {
		t.Fatal(err)
	}
	b.now = b.now.Add(10 * time.Second)
	_ = b.check(t)
	if err := b.check(t); err != nil {
		t.Errorf("CheckFolders() once the folder can be made = %v, want nil", err)
	}
}

func TestCheckFoldersRemovesWhatAKilledTestLeft(t *testing.T) {
	b := newFolderBench(t)
	left := filepath.Join(b.dirs[0], ".mount-test-KILLED")
	task := filepath.Join(b.dirs[0], "task")
	for _, dir := range []string{left, task} {
		if err := os.MkdirAll(filepath.Join(dir, "folder"), 0o700); err != nil {
			t.Fatal(err)
		}
	}

	if err := b.check(t); err != nil {
		t.Fatal(err)
	}

	if _, err := os.Stat(left); !errors.Is(err, fs.ErrNotExist) {
		t.Errorf("the old test folder is still there: %v", err)
	}
	if _, err := os.Stat(task); err != nil {
		t.Errorf("a task's folder is gone: %v", err)
	}
}
