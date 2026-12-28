package runstate_test

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/runstate"
)

func newStore(t *testing.T) *runstate.Store {
	t.Helper()
	return &runstate.Store{Dir: filepath.Join(t.TempDir(), "runs")}
}

func open(t *testing.T, store *runstate.Store, taskID string) runstate.State {
	t.Helper()
	state, err := store.Open(taskID)
	if err != nil {
		t.Fatalf("Open(%q) failed: %v", taskID, err)
	}
	return state
}

func taskIDs(t *testing.T, store *runstate.Store) []string {
	t.Helper()
	states, err := store.States()
	if err != nil {
		t.Fatalf("States() failed: %v", err)
	}
	ids := make([]string, len(states))
	for i, state := range states {
		ids[i] = state.TaskID
	}
	return ids
}

func TestOpenRefusesAStoreInsideABenchWideRootAndANameThatIsNoFolder(t *testing.T) {
	shared := t.TempDir()
	inside := &runstate.Store{Dir: filepath.Join(shared, "runs"), Shared: []string{shared}}

	if _, err := inside.Open("task-1"); !errors.Is(err, runstate.ErrSharedRoot) {
		t.Errorf("Open() inside a bench-wide root = %v, want ErrSharedRoot", err)
	}
	if _, err := newStore(t).Open("../task"); !errors.Is(err, runstate.ErrTaskName) {
		t.Errorf("Open() of a path = %v, want ErrTaskName", err)
	}
}

func TestOpenRestoresWhatARunChangedWithoutFollowingItsLinks(t *testing.T) {
	store := newStore(t)
	state := open(t, store, "task-1")
	outside := t.TempDir()
	if err := os.RemoveAll(state.HooksRoot()); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(outside, state.HooksRoot()); err != nil {
		t.Fatal(err)
	}

	open(t, store, "task-1")

	if info, err := os.Lstat(state.HooksRoot()); err != nil || !info.IsDir() {
		t.Errorf("Lstat() = %v, %v; want a folder again", info, err)
	}
	if entries, err := os.ReadDir(outside); err != nil || len(entries) != 0 {
		t.Errorf("outside holds %v, %v; want nothing written through the link", entries, err)
	}
}

func TestRemoveDeletesAnEndedRunAndNothingItLinksTo(t *testing.T) {
	store := newStore(t)
	state := open(t, store, "task-1")
	outside := t.TempDir()
	kept := filepath.Join(outside, "kept")
	if err := os.WriteFile(kept, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	locked := filepath.Join(state.MailboxRoot(), "locked")
	if err := os.Mkdir(locked, 0o700); err != nil {
		t.Fatal(err)
	}
	for _, link := range []string{filepath.Join(locked, "folder"), filepath.Join(state.MailboxRoot(), "file")} {
		if err := os.Symlink(outside, link); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.Chmod(locked, 0); err != nil {
		t.Fatal(err)
	}
	if err := store.Bind("task-1", "session-1"); err != nil {
		t.Fatal(err)
	}

	if err := store.Remove("task-1"); !errors.Is(err, runstate.ErrRunGoesOn) {
		t.Errorf("Remove() of a run going on = %v, want ErrRunGoesOn", err)
	}
	if err := store.End("task-1"); err != nil {
		t.Fatal(err)
	}
	if err := store.Remove("task-1"); err != nil {
		t.Fatal(err)
	}
	deleteRemoved(t, store)

	if _, err := os.Lstat(state.Dir); !errors.Is(err, fs.ErrNotExist) {
		t.Errorf("Lstat() = %v, want the run's folder gone", err)
	}
	if _, err := os.Stat(kept); err != nil {
		t.Errorf("what the run linked to: %v, want it kept", err)
	}
	if ended, err := store.SessionEnded("session-1"); err != nil || !ended {
		t.Errorf("SessionEnded() = %v, %v; want the session remembered", ended, err)
	}
}

func TestBindLeavesASessionWithTheRunThatHeldItFirst(t *testing.T) {
	store := newStore(t)
	open(t, store, "task-1")
	open(t, store, "task-2")
	for _, taskID := range []string{"task-1", "task-2"} {
		if err := store.Bind(taskID, "session-1"); err != nil {
			t.Fatal(err)
		}
	}

	holder, held, err := store.Holder("session-1")
	if err != nil || !held || holder.TaskID != "task-1" {
		t.Errorf("Holder() = %q, %v, %v; want task-1", holder.TaskID, held, err)
	}
}

func TestSessionsAreForgottenAfterAMonth(t *testing.T) {
	store := newStore(t)
	now := time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC)
	store.Now = func() time.Time { return now }
	open(t, store, "task-1")
	if err := errors.Join(store.Bind("task-1", "session-1"), store.End("task-1"), store.Remove("task-1")); err != nil {
		t.Fatal(err)
	}

	now = now.Add(31 * 24 * time.Hour)
	open(t, store, "task-2")

	if ended, err := store.SessionEnded("session-1"); err != nil || ended {
		t.Errorf("SessionEnded() = %v, %v; want it forgotten", ended, err)
	}
}

func TestANewStoreTakesInTheFoldersItsLedgerDoesNotName(t *testing.T) {
	tests := map[string]string{"with no ledger": "", "with a damaged ledger": "{not json"}
	for name, ledger := range tests {
		t.Run(name, func(t *testing.T) {
			dir := filepath.Join(t.TempDir(), "runs")
			if err := os.MkdirAll(filepath.Join(dir, "task-1", "state"), 0o700); err != nil {
				t.Fatal(err)
			}
			if ledger != "" {
				if err := os.WriteFile(filepath.Join(dir, "ledger.json"), []byte(ledger), 0o600); err != nil {
					t.Fatal(err)
				}
			}

			got := taskIDs(t, &runstate.Store{Dir: dir})

			if diff := cmp.Diff([]string{"task-1"}, got); diff != "" {
				t.Errorf("runs (-want +got):\n%s", diff)
			}
			if _, err := os.Stat(filepath.Join(dir, "task-1", "state")); err != nil {
				t.Errorf("the folder was deleted at load: %v", err)
			}
			if _, err := os.Stat(filepath.Join(dir, "ledger.json.bad")); (err == nil) != (ledger != "") {
				t.Errorf("Stat(ledger.json.bad) = %v, want the damaged ledger kept beside", err)
			}
		})
	}
}

// linkTargets are what a run can put a link to in place of a folder of its own:
// a folder outside the runs' and a sibling run's. Both hold the same files as a
// run's folder, but no marker, so one written through a link shows.
func linkTargets(t *testing.T, store *runstate.Store) map[string]string {
	t.Helper()
	sibling := open(t, store, "task-sibling")
	if err := os.Remove(filepath.Join(sibling.HooksRoot(), "bench-daemon.json")); err != nil {
		t.Fatal(err)
	}
	targets := map[string]string{"outside": filepath.Join(t.TempDir(), "outside"), "sibling": sibling.Dir}
	for _, dir := range targets {
		for _, root := range []string{"agentic", "dash"} {
			kept := filepath.Join(dir, "state", root, "locked", "kept")
			if err := os.MkdirAll(filepath.Dir(kept), 0o700); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(kept, nil, 0o600); err != nil {
				t.Fatal(err)
			}
			if err := os.Chmod(filepath.Dir(kept), 0o500); err != nil {
				t.Fatal(err)
			}
			t.Cleanup(func() { _ = os.Chmod(filepath.Dir(kept), 0o700) })
		}
	}
	return targets
}

// contents names every path under dir with its mode.
func contents(t *testing.T, dir string) []string {
	t.Helper()
	var found []string
	err := filepath.WalkDir(dir, func(path string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		info, err := entry.Info()
		found = append(found, path+" "+info.Mode().String())
		return err
	})
	if err != nil {
		t.Fatal(err)
	}
	return found
}

func TestOpenAndRemoveTouchNothingBehindALinkInPlaceOfARunsFolder(t *testing.T) {
	folders := []string{"", "state", filepath.Join("state", "agentic"), filepath.Join("state", "dash")}
	operations := map[string]func(t *testing.T, store *runstate.Store){
		"open again": func(t *testing.T, store *runstate.Store) { open(t, store, "task-evil") },
		"remove": func(t *testing.T, store *runstate.Store) {
			if err := errors.Join(store.End("task-evil"), store.Remove("task-evil")); err != nil {
				t.Fatal(err)
			}
			deleteRemoved(t, store)
		},
	}
	for operation, apply := range operations {
		for _, folder := range folders {
			for _, where := range []string{"outside", "sibling"} {
				t.Run(operation+" with "+filepath.Join("run", folder)+" linked to "+where, func(t *testing.T) {
					store := newStore(t)
					target := linkTargets(t, store)[where]
					state := open(t, store, "task-evil")
					linked := filepath.Join(state.Dir, folder)
					if err := errors.Join(os.RemoveAll(linked), os.Symlink(filepath.Join(target, folder), linked)); err != nil {
						t.Fatal(err)
					}
					before := contents(t, target)

					apply(t, store)

					if diff := cmp.Diff(before, contents(t, target)); diff != "" {
						t.Errorf("what the link pointed to (-before +after):\n%s", diff)
					}
					info, err := os.Lstat(linked)
					if operation == "remove" && !errors.Is(err, fs.ErrNotExist) {
						t.Errorf("Lstat() = %v, %v; want the link gone", info, err)
					}
					if operation == "open again" && (err != nil || !info.IsDir()) {
						t.Errorf("Lstat() = %v, %v; want a folder again", info, err)
					}
				})
			}
		}
	}
}

func TestANewStoreDoesNotTakeInALinkAmongTheRuns(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "runs")
	if err := errors.Join(os.Mkdir(dir, 0o700), os.Symlink(t.TempDir(), filepath.Join(dir, "task-1"))); err != nil {
		t.Fatal(err)
	}

	if got := taskIDs(t, &runstate.Store{Dir: dir}); len(got) != 0 {
		t.Errorf("runs = %v, want none", got)
	}
}
