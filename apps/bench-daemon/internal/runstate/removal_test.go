package runstate_test

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/runstate"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/runstate/runstatetest"
)

const deepLevels = 2000

// watchedContext calls onCheck each time the deletion asks whether to go on,
// which it does before every entry it deletes.
type watchedContext struct {
	context.Context
	onCheck func()
}

func (c watchedContext) Err() error {
	c.onCheck()
	return c.Context.Err()
}

func leftovers(t *testing.T, store *runstate.Store) []string {
	t.Helper()
	entries, err := os.ReadDir(store.Dir)
	if err != nil {
		t.Fatal(err)
	}
	var names []string
	for _, entry := range entries {
		if strings.HasPrefix(entry.Name(), ".removed-") {
			names = append(names, entry.Name())
		}
	}
	return names
}

func deleteRemoved(t *testing.T, store *runstate.Store) {
	t.Helper()
	if err := store.DeleteRemoved(t.Context()); err != nil {
		t.Fatalf("DeleteRemoved() failed: %v", err)
	}
	if left := leftovers(t, store); len(left) != 0 {
		t.Fatalf("left after DeleteRemoved(): %q", left)
	}
}

// removeRun ends the run and sets its folders aside, and has whatever is left
// of them deleted when the test ends.
func removeRun(t *testing.T, store *runstate.Store, taskID string) {
	t.Helper()
	if err := errors.Join(store.End(taskID), store.Remove(taskID)); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := store.DeleteRemoved(context.Background()); err != nil {
			t.Errorf("clean up: %v", err)
		}
	})
}

// removeDeepRun makes a run with a very deep tree in its mailbox, and removes
// it. Every tenth level can be opened by nobody.
func removeDeepRun(t *testing.T, store *runstate.Store, taskID string) {
	t.Helper()
	state := open(t, store, taskID)
	runstatetest.Nest(t, state.MailboxRoot(), deepLevels, func(level int, parent *os.Root) {
		if level%10 != 0 {
			return
		}
		if err := parent.Chmod(runstatetest.Level, 0); err != nil {
			t.Fatal(err)
		}
	})
	removeRun(t, store, taskID)
}

func TestTheStoreAnswersWhileADeepTreeIsBeingDeleted(t *testing.T) {
	store := newStore(t)
	open(t, store, "task-other")
	if err := store.Bind("task-other", "session-other"); err != nil {
		t.Fatal(err)
	}
	removeDeepRun(t, store, "task-deep")
	setAside := leftovers(t, store)

	halfway, goOn := make(chan struct{}), make(chan struct{})
	checks := 0
	watched := watchedContext{t.Context(), func() {
		if checks++; checks == deepLevels {
			close(halfway)
			<-goOn
		}
	}}
	deleted := make(chan error, 1)
	go func() { deleted <- store.DeleteRemoved(watched) }()
	<-halfway

	if left := leftovers(t, store); len(left) == 0 || cmp.Equal(setAside, left) {
		t.Errorf("left halfway = %q, want something other than %q", left, setAside)
	}
	answered := make(chan error, 1)
	go func() {
		_, statesErr := store.States()
		_, _, stateErr := store.State("task-other")
		_, _, holderErr := store.Holder("session-other")
		_, endedErr := store.SessionEnded("session-other")
		_, newErr := store.Open("task-new")
		_, sameErr := store.Open("task-deep")
		answered <- errors.Join(statesErr, stateErr, holderErr, endedErr, newErr, sameErr,
			store.Bind("task-new", "session-new"), store.End("task-other"), store.Remove("task-other"))
	}()
	select {
	case err := <-answered:
		if err != nil {
			t.Error(err)
		}
	case <-time.After(20 * time.Second):
		t.Error("the store does not answer while a tree is being deleted")
	}

	close(goOn)
	if err := <-deleted; err != nil {
		t.Fatal(err)
	}
	if diff := cmp.Diff([]string{"task-new", "task-deep"}, taskIDs(t, store)); diff != "" {
		t.Errorf("runs (-want +got):\n%s", diff)
	}
	if _, err := os.Stat(filepath.Join(store.Dir, "task-deep", "state", "agentic")); err != nil {
		t.Errorf("the folders of the new run: %v", err)
	}
}

func openHandles(t *testing.T) int {
	t.Helper()
	listing, err := os.Open("/dev/fd")
	if err != nil {
		t.Skipf("the open files cannot be listed: %v", err)
	}
	defer func() { _ = listing.Close() }()
	names, _ := listing.Readdirnames(-1)
	return len(names)
}

func TestADeepTreeIsDeletedWithAFewOpenFiles(t *testing.T) {
	store := newStore(t)
	removeDeepRun(t, store, "task-deep")

	before, most := openHandles(t), 0
	started := time.Now()
	watched := watchedContext{t.Context(), func() { most = max(most, openHandles(t)) }}
	if err := store.DeleteRemoved(watched); err != nil {
		t.Fatal(err)
	}
	t.Logf("deleted %d levels in %s", deepLevels, time.Since(started))

	if left := leftovers(t, store); len(left) != 0 {
		t.Errorf("left: %q", left)
	}
	if most > before+10 {
		t.Errorf("%d files were open at once, %d before", most, before)
	}
}

func TestACancelledDeletionStopsAndALaterDaemonFinishesIt(t *testing.T) {
	const files, checks = 3000, 100
	tests := map[string]func(t *testing.T, store *runstate.Store){
		"in a deep tree": func(t *testing.T, store *runstate.Store) { removeDeepRun(t, store, "task-1") },
		"in a wide folder": func(t *testing.T, store *runstate.Store) {
			state := open(t, store, "task-1")
			for i := range files {
				if err := os.WriteFile(filepath.Join(state.Dir, fmt.Sprint(i)), nil, 0o600); err != nil {
					t.Fatal(err)
				}
			}
			removeRun(t, store, "task-1")
		},
	}
	for name, remove := range tests {
		t.Run(name, func(t *testing.T) {
			store := newStore(t)
			remove(t, store)
			ctx, cancel := context.WithCancel(t.Context())
			defer cancel()
			checked := 0
			watched := watchedContext{ctx, func() {
				if checked++; checked == checks {
					cancel()
				}
			}}

			if err := store.DeleteRemoved(watched); !errors.Is(err, context.Canceled) {
				t.Fatalf("DeleteRemoved() = %v, want context.Canceled", err)
			}
			if checked > checks+3 {
				t.Errorf("went on for %d entries after it was cancelled", checked-checks)
			}
			if len(leftovers(t, store)) == 0 {
				t.Fatal("nothing is left of the folder")
			}

			later := &runstate.Store{Dir: store.Dir}
			if got := taskIDs(t, later); len(got) != 0 {
				t.Errorf("runs = %q, want no leftover taken for one", got)
			}
			deleteRemoved(t, later)
		})
	}
}

func TestANewRunSurvivesTheDeletionOfTheOneBeforeIt(t *testing.T) {
	store := newStore(t)
	for round := range 200 {
		state := open(t, store, "task-1")
		if err := errors.Join(os.MkdirAll(filepath.Join(state.Dir, "a", "b", "c"), 0o700), store.End("task-1")); err != nil {
			t.Fatal(err)
		}
		written := filepath.Join(state.MailboxRoot(), fmt.Sprint("round-", round))

		var working sync.WaitGroup
		working.Go(func() {
			_, err := store.Open("task-1")
			if err := errors.Join(err, os.WriteFile(written, nil, 0o600)); err != nil {
				t.Errorf("round %d: open again: %v", round, err)
			}
		})
		working.Go(func() {
			if err := store.Remove("task-1"); err != nil && !errors.Is(err, runstate.ErrRunGoesOn) {
				t.Errorf("round %d: Remove() = %v", round, err)
			}
			if err := store.DeleteRemoved(t.Context()); err != nil {
				t.Errorf("round %d: DeleteRemoved() = %v", round, err)
			}
		})
		working.Wait()

		if current, held, err := store.State("task-1"); err != nil || !held || current.Ended() {
			t.Fatalf("round %d: State() = %+v, %v, %v; want the run going on", round, current, held, err)
		}
		for _, path := range []string{written, filepath.Join(state.HooksRoot(), "bench-daemon.json")} {
			if _, err := os.Stat(path); err != nil {
				t.Fatalf("round %d: %v", round, err)
			}
		}
	}
}

func TestACrashBetweenSettingAsideAndForgettingARunIsMadeGood(t *testing.T) {
	store := newStore(t)
	state := open(t, store, "task-1")
	if err := errors.Join(
		store.Bind("task-1", "session-1"), store.End("task-1"),
		os.Rename(state.Dir, filepath.Join(store.Dir, ".removed-CRASHED")),
		os.MkdirAll(filepath.Join(store.Dir, ".removed-OLDER", "a", "b"), 0o700),
	); err != nil {
		t.Fatal(err)
	}

	later := &runstate.Store{Dir: store.Dir}
	if diff := cmp.Diff([]string{"task-1"}, taskIDs(t, later)); diff != "" {
		t.Errorf("runs (-want +got):\n%s", diff)
	}
	deleteRemoved(t, later)
	if err := later.Remove("task-1"); err != nil {
		t.Fatal(err)
	}

	if got := taskIDs(t, later); len(got) != 0 {
		t.Errorf("runs = %q, want none", got)
	}
	if ended, err := later.SessionEnded("session-1"); err != nil || !ended {
		t.Errorf("SessionEnded() = %v, %v; want the session remembered", ended, err)
	}
}

func TestARunWhoseEntryCannotBeDroppedIsRemovedLater(t *testing.T) {
	store := newStore(t)
	state := open(t, store, "task-1")
	if err := errors.Join(store.Bind("task-1", "session-1"), store.End("task-1")); err != nil {
		t.Fatal(err)
	}
	ledger := filepath.Join(store.Dir, "ledger.json")
	store.Now = func() time.Time {
		if _, err := os.Lstat(state.Dir); errors.Is(err, fs.ErrNotExist) {
			_ = errors.Join(os.Rename(ledger, ledger+".kept"), os.MkdirAll(filepath.Join(ledger, "full"), 0o700))
		}
		return time.Now()
	}

	if err := store.Remove("task-1"); err == nil {
		t.Fatal("Remove() succeeded, want the ledger's failure")
	}
	store.Now = nil
	if err := errors.Join(os.RemoveAll(ledger), os.Rename(ledger+".kept", ledger)); err != nil {
		t.Fatal(err)
	}
	if diff := cmp.Diff([]string{"task-1"}, taskIDs(t, store)); diff != "" {
		t.Errorf("runs after the failure (-want +got):\n%s", diff)
	}
	deleteRemoved(t, store)
	if err := store.Remove("task-1"); err != nil {
		t.Fatal(err)
	}

	if got := taskIDs(t, store); len(got) != 0 {
		t.Errorf("runs = %q, want none", got)
	}
}

func TestDeletionTouchesNothingBehindALink(t *testing.T) {
	store := newStore(t)
	targets := linkTargets(t, store)
	before := map[string][]string{}
	for where, target := range targets {
		before[where] = contents(t, target)
		if err := os.Symlink(target, filepath.Join(store.Dir, ".removed-"+where)); err != nil {
			t.Fatal(err)
		}
	}
	state := open(t, store, "task-links")
	runstatetest.Nest(t, state.Dir, 50, func(level int, parent *os.Root) {
		for where, target := range targets {
			if err := parent.Symlink(target, fmt.Sprint(where, level)); err != nil {
				t.Fatal(err)
			}
		}
		if err := errors.Join(
			parent.Symlink(runstatetest.Level, fmt.Sprint("sideways", level)),
			parent.Symlink("..", fmt.Sprint("up", level)),
			parent.Symlink("../../task-sibling/state", fmt.Sprint("across", level)),
		); err != nil {
			t.Fatal(err)
		}
	})
	removeRun(t, store, "task-links")

	deleteRemoved(t, store)

	for where, target := range targets {
		if diff := cmp.Diff(before[where], contents(t, target)); diff != "" {
			t.Errorf("what the links to %s pointed to (-before +after):\n%s", where, diff)
		}
	}
}

func TestAFolderStillBeingWrittenIntoHoldsUpNothingAndIsDeletedLater(t *testing.T) {
	store := newStore(t)
	state := open(t, store, "task-busy")
	busy, err := os.OpenRoot(state.Dir)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = busy.Close() }()
	removeRun(t, store, "task-busy")
	open(t, store, "task-quiet")
	removeRun(t, store, "task-quiet")

	written := 0
	watched := watchedContext{t.Context(), func() {
		written++
		if file, err := busy.Create(fmt.Sprint(written)); err == nil {
			_ = file.Close()
		}
	}}
	err = store.DeleteRemoved(watched)

	left := leftovers(t, store)
	if err == nil || len(left) != 1 || !strings.Contains(err.Error(), left[0]) {
		t.Errorf("DeleteRemoved() = %v with %q left, want only the busy folder left and named", err, left)
	}
	deleteRemoved(t, store)
}

func TestARunsNamesAreQuotedInWhatIsSaidOfAFailedDeletion(t *testing.T) {
	store := newStore(t)
	if err := os.MkdirAll(filepath.Join(store.Dir, ".removed-1"), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := errors.Join(os.Symlink("nowhere", filepath.Join(store.Dir, ".removed-2")), os.Chmod(store.Dir, 0o500)); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.Chmod(store.Dir, 0o700) })
	if os.Geteuid() == 0 {
		t.Skip("root ignores file modes")
	}

	err := store.DeleteRemoved(t.Context())

	if !errors.Is(err, fs.ErrPermission) {
		t.Fatalf("DeleteRemoved() = %v, want a permission error", err)
	}
	lines := strings.Split(err.Error(), "\n")
	slices.Sort(lines)
	want := []string{`delete ".removed-1": permission denied`, `delete ".removed-2": permission denied`}
	if diff := cmp.Diff(want, lines); diff != "" {
		t.Errorf("what is said (-want +got):\n%s", diff)
	}
}
