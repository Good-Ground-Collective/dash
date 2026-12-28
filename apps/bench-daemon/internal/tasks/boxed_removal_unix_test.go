//go:build unix

package tasks_test

import (
	"context"
	"errors"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
)

// removedAtTheEnd has whatever is left of dir deleted when the test ends, by
// tools that cope with the trees made here, which t.TempDir does not.
func removedAtTheEnd(t *testing.T, dir string) {
	t.Helper()
	t.Cleanup(func() {
		_ = exec.Command("chmod", "-R", "u+rwx", dir).Run()
		_ = exec.Command("rm", "-rf", dir).Run()
	})
}

// nestIgnored makes levels folders inside each other in a folder of dir that
// git ignores, far deeper than a path can reach, and has plant fill the
// deepest. The tree is made of short chains, each renaming the tree so far to
// its end, as making a folder costs more the deeper it is.
func nestIgnored(t *testing.T, dir string, levels int, plant func(deepest *os.Root) error) {
	t.Helper()

	const chain = 300
	deep := filepath.Join(dir, "deep")
	tree, next := filepath.Join(deep, "tree"), filepath.Join(deep, "next")
	end := strings.Repeat("d/", chain)
	writeFile(t, filepath.Join(dir, ".gitignore"), "deep\n")
	if err := os.MkdirAll(filepath.Join(tree, end), 0o700); err != nil {
		t.Fatal(err)
	}
	deepest, err := os.OpenRoot(filepath.Join(tree, end))
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = deepest.Close() }()
	if err := plant(deepest); err != nil {
		t.Fatal(err)
	}

	for range levels/chain - 1 {
		if err := os.MkdirAll(filepath.Join(next, end), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.Rename(tree, filepath.Join(next, end, "d")); err != nil {
			t.Fatal(err)
		}
		if err := os.Rename(next, tree); err != nil {
			t.Fatal(err)
		}
	}
}

// closedFolder leaves in folder one that nobody may open, holding a file.
func closedFolder(folder *os.Root) error {
	return errors.Join(
		folder.Mkdir("closed", 0o700),
		folder.WriteFile("closed/file", []byte("closed"), 0o600),
		folder.Chmod("closed", 0),
	)
}

func (f *boxedFixture) wantRemoved() {
	f.t.Helper()

	if _, err := os.Lstat(f.dir); !errors.Is(err, fs.ErrNotExist) {
		f.t.Errorf("Lstat() = %v, want the folder gone", err)
	}
}

func TestBoxedReleaseRemovesATreeDeeperThanAPathReaches(t *testing.T) {
	for name, levels := range map[string]int{"3000 levels": 3000, "6000 levels": 6000} {
		t.Run(name, func(t *testing.T) {
			f := newBoxedIn(t, newRepos(t))
			removedAtTheEnd(t, f.dir)
			outside := t.TempDir()
			kept, closed := filepath.Join(outside, "kept"), filepath.Join(outside, "closed")
			writeFile(t, kept, "outside")
			if err := os.Mkdir(closed, 0); err != nil {
				t.Fatal(err)
			}
			links := func(folder *os.Root) error {
				return errors.Join(
					folder.Symlink(outside, "to-folder"),
					folder.Symlink(kept, "to-file"),
					folder.Symlink(closed, "to-closed"),
				)
			}
			nestIgnored(t, f.dir, levels, func(deepest *os.Root) error {
				return errors.Join(closedFolder(deepest), links(deepest), syscall.Mkfifo(filepath.Join(f.dir, "pipe"), 0o600))
			})
			top, err := os.OpenRoot(f.dir)
			if err != nil {
				t.Fatal(err)
			}
			defer func() { _ = top.Close() }()
			if err := errors.Join(links(top), top.Chmod(".", 0)); err != nil {
				t.Fatal(err)
			}
			f.workspaces.RemoveLimit = 30 * time.Second

			if err := f.workspaces.Release(t.Context(), "task-1"); err != nil {
				t.Fatalf("Release() failed: %v", err)
			}

			f.wantRemoved()
			if got := read(t, kept); got != "outside" {
				t.Errorf("the file outside = %q", got)
			}
			info, err := os.Lstat(closed)
			if err != nil {
				t.Fatal(err)
			}
			if info.Mode().Perm() != 0 {
				t.Errorf("the closed folder outside has mode %v, want none", info.Mode().Perm())
			}
		})
	}
}

func TestBoxedRemovalCutOffAtItsLimitIsFinishedLater(t *testing.T) {
	f := newBoxedIn(t, newRepos(t))
	writeFile(t, filepath.Join(f.dir, "note.txt"), "work")
	f.workspaces.RemoveLimit = -time.Second

	err := f.workspaces.Release(context.WithoutCancel(t.Context()), "task-1")

	if err == nil || !strings.Contains(err.Error(), f.dir) || !strings.Contains(err.Error(), "time limit of -1s") {
		t.Fatalf("Release() = %v, want an error naming the folder and the limit", err)
	}
	if got := read(t, filepath.Join(f.dir, "note.txt")); got != "work" {
		t.Errorf("note = %q, want the folder kept", got)
	}
	if entries := ledgerEntries(t, f.repos.root); len(entries) != 1 || !entries[0].Disposable {
		t.Errorf("ledger = %+v, want the entry kept and disposable", entries)
	}

	f.workspaces.RemoveLimit = 0
	if err := f.workspaces.Release(t.Context(), "task-1"); err != nil {
		t.Fatalf("Release() later failed: %v", err)
	}
	f.wantRemoved()
	if got := git(t, f.repos.clone, "show", boxedBranch+"^1:note.txt"); got != "work" {
		t.Errorf("saved note = %q, want work", got)
	}
}

func TestBoxedChatIsNotResumedInAFolderBeingRemoved(t *testing.T) {
	cases := map[string]struct {
		repository bool
		want       map[string]string
	}{
		"with a repository":    {repository: true, want: map[string]string{"note.txt": "work"}},
		"without a repository": {want: map[string]string{}},
	}
	for name, c := range cases {
		t.Run(name, func(t *testing.T) {
			f := newBoxedIn(t, newRepos(t))
			assignment := chatAssignment("task-1")
			if !c.repository {
				if err := f.workspaces.Release(t.Context(), "task-1"); err != nil {
					t.Fatal(err)
				}
				assignment.Payload.Repository = nil
				dir, err := f.workspaces.PrepareBoxed(t.Context(), assignment)
				if err != nil {
					t.Fatal(err)
				}
				f.dir = dir
			}
			writeFile(t, filepath.Join(f.dir, "note.txt"), "work")
			f.workspaces.RemoveLimit = -time.Second
			if err := f.workspaces.Shelve(t.Context(), "task-1"); err == nil {
				t.Fatal("Shelve() succeeded, want it cut off")
			}
			f.workspaces.RemoveLimit = 0

			dir, err := f.workspaces.PrepareBoxed(t.Context(), assignment)
			if err != nil {
				t.Fatalf("PrepareBoxed() failed: %v", err)
			}

			if dir == f.dir {
				t.Fatal("the chat was resumed in the folder being removed")
			}
			f.wantRemoved()
			got := map[string]string{}
			if content, err := os.ReadFile(filepath.Join(dir, "note.txt")); err == nil {
				got["note.txt"] = string(content)
			}
			if diff := cmp.Diff(c.want, got); diff != "" {
				t.Errorf("the new folder (-want +got):\n%s", diff)
			}
		})
	}
}

func TestBoxedSaveHoldsFoldersTheTaskClosed(t *testing.T) {
	f := newBoxedIn(t, newRepos(t))
	removedAtTheEnd(t, f.dir)
	writeFile(t, filepath.Join(f.dir, "locked", "in", "file"), "read only")
	writeFile(t, filepath.Join(f.dir, "closed", "file"), "closed")
	top, err := os.OpenRoot(f.dir)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = top.Close() }()
	if err := errors.Join(
		top.Chmod("locked/in", 0o500), top.Chmod("locked", 0o500), top.Chmod("closed", 0), top.Chmod(".", 0),
	); err != nil {
		t.Fatal(err)
	}

	if err := f.workspaces.Release(t.Context(), "task-1"); err != nil {
		t.Fatalf("Release() failed: %v", err)
	}

	f.wantRemoved()
	for path, want := range map[string]string{"locked/in/file": "read only", "closed/file": "closed"} {
		if got := git(t, f.repos.clone, "show", boxedBranch+"^1:"+path); got != want {
			t.Errorf("saved %s = %q, want %q", path, got, want)
		}
	}
}
