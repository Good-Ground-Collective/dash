package command_test

import (
	"context"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/runstate"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/runstate/runstatetest"
)

// setAside names the folders of removed runs that are yet to be deleted.
func (b *runBench) setAside(t *testing.T) []string {
	t.Helper()
	entries, err := os.ReadDir(b.template.States.Dir)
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

// endDeepRun leaves the ended run of an earlier daemon that nested folders far
// deeper than a path can reach.
func (b *runBench) endDeepRun(t *testing.T) {
	t.Helper()
	state := b.openRun(t, "task-deep")
	runstatetest.Nest(t, state.Dir, 3000, nil)
	b.endRun(t, "task-deep", time.Hour)
	t.Cleanup(func() {
		b.stop()
		store := &runstate.Store{Dir: b.template.States.Dir}
		if err := errors.Join(store.Remove("task-deep"), store.DeleteRemoved(context.Background())); err != nil {
			t.Errorf("clean up: %v", err)
		}
	})
}

// deleting waits until the deletion has got further than it was at seen.
func (b *runBench) deleting(t *testing.T, seen []string) []string {
	t.Helper()
	var now []string
	waitFor(t, "the deletion to go on", func() bool {
		now = b.setAside(t)
		return len(now) > 0 && !slices.Equal(now, seen)
	})
	return now
}

func TestServeDeliversOtherSessionsAnswersWhileADeepRunIsBeingDeleted(t *testing.T) {
	b := newRunBench(t, writingScript)
	if err := os.MkdirAll(filepath.Join(b.daemon.MailboxRoot, "s-owner"), 0o755); err != nil {
		t.Fatal(err)
	}
	b.endDeepRun(t)

	b.start(t)
	before := b.deleting(t, b.deleting(t, nil))
	_, answer := answerFor(1, "s-owner")
	b.server.QueueAnswer(answer)
	waitFor(t, "the interactive session's answer", func() bool { return len(inbox(t, b.daemon.MailboxRoot, "s-owner")) == 1 })
	after := b.setAside(t)

	if len(after) == 0 || slices.Equal(before, after) {
		t.Errorf("set aside when the answer was queued %q and once it was there %q, want the deletion going on all along", before, after)
	}
	waitFor(t, "the deletion to finish", func() bool { return len(b.setAside(t)) == 0 })
	b.stateRemoved(t, "task-deep")
	b.stop()
}

func TestServeFinishesTheDeletionAStoppedDaemonLeft(t *testing.T) {
	b := newRunBench(t, writingScript)
	b.endDeepRun(t)
	b.start(t)
	b.deleting(t, b.deleting(t, nil))
	b.stop()
	if len(b.setAside(t)) == 0 {
		t.Fatal("nothing was left to delete when the daemon stopped")
	}

	b.template.States = &runstate.Store{Dir: b.template.States.Dir}
	b.start(t)

	waitFor(t, "the deletion to finish", func() bool { return len(b.setAside(t)) == 0 })
	b.stop()
	if states, err := b.template.States.States(); err != nil || len(states) != 0 {
		t.Errorf("States() = %v, %v; want no leftover taken for a run", states, err)
	}
}

func TestServeSendsNothingFromFoldersThatWereSetAside(t *testing.T) {
	b := newRunBench(t, writingScript)
	state := b.openRun(t, "task-1")
	if err := b.template.States.Bind("task-1", "s-1"); err != nil {
		t.Fatal(err)
	}
	b.endRun(t, "task-1", time.Hour)
	ledger := filepath.Join(b.template.States.Dir, "ledger.json")
	spoiled := false
	b.template.States.Now = func() time.Time {
		if _, err := os.Lstat(state.Dir); !spoiled && errors.Is(err, fs.ErrNotExist) {
			spoiled = true
			plantWaiting(t, runstate.State{Dir: filepath.Join(b.template.States.Dir, b.setAside(t)[0])}, "s-1")
			if err := errors.Join(os.Rename(ledger, ledger+".kept"), os.MkdirAll(filepath.Join(ledger, "full"), 0o700)); err != nil {
				t.Error(err)
			}
		}
		return time.Now()
	}

	b.start(t)
	waitFor(t, "the ledger's failure", func() bool { return strings.Contains(b.said.String(), "write the ledger of task runs") })
	b.morePolls(t)
	if err := errors.Join(os.RemoveAll(ledger), os.Rename(ledger+".kept", ledger)); err != nil {
		t.Fatal(err)
	}
	b.stateRemoved(t, "task-1")
	waitFor(t, "the folder to be deleted", func() bool { return len(b.setAside(t)) == 0 })
	b.stop()

	if envelopes, beats := b.server.MailboxDeliveries(), b.server.Deliveries(); envelopes != 0 || beats != 0 {
		t.Errorf("Dash was sent %d envelopes and %d heartbeats of a removed run", envelopes, beats)
	}
}

func TestServeSaysOnceThatARemovedRunCannotBeDeletedAndKeepsTrying(t *testing.T) {
	skipIfModesAreIgnored(t)
	b := newRunBench(t, writingScript)
	b.daemon.RunPoll = time.Millisecond
	runs := b.template.States.Dir
	if err := errors.Join(os.MkdirAll(filepath.Join(runs, ".removed-STUCK"), 0o700), os.Chmod(runs, 0o500)); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.Chmod(runs, 0o700) })

	b.start(t)
	const failure = "could not delete all that removed task runs left"
	waitFor(t, "the failure to be said", func() bool { return strings.Contains(b.said.String(), failure) })
	for range 5 {
		b.morePolls(t)
	}
	if err := os.Chmod(runs, 0o700); err != nil {
		t.Fatal(err)
	}
	waitFor(t, "the folder to be deleted", func() bool { return len(b.setAside(t)) == 0 })
	b.stop()

	if got := strings.Count(b.said.String(), failure); got != 1 {
		t.Errorf("the failure was said %d times, want once:\n%s", got, b.said.String())
	}
}
