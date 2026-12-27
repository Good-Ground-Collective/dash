package tasks_test

import (
	"context"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
	"github.com/google/go-cmp/cmp/cmpopts"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
)

const (
	eightDays          = 8 * 24 * time.Hour
	fakeRunGitHubToken = "fake-run-github-value"
)

// movingClock is the current time, moved ahead by what the test adds.
type movingClock struct{ ahead atomic.Int64 }

func (c *movingClock) now() time.Time { return time.Now().Add(time.Duration(c.ahead.Load())) }

func (c *movingClock) add(d time.Duration) { c.ahead.Add(int64(d)) }

// leaveWork changes a tracked file, commits on the detached HEAD and leaves an
// untracked file in the folder.
func leaveWork(t *testing.T, dir string) {
	t.Helper()

	writeFile(t, filepath.Join(dir, "committed.txt"), "committed work")
	git(t, dir, "add", "committed.txt")
	git(t, dir, "commit", "-m", "work on a detached HEAD")
	writeFile(t, filepath.Join(dir, "first.txt"), "changed")
	writeFile(t, filepath.Join(dir, "unpushed.txt"), unpushed)
}

func wantSaved(t *testing.T, clone, taskID string) {
	t.Helper()

	want := map[string]string{"committed.txt": "committed work", "first.txt": "changed", "unpushed.txt": unpushed}
	if diff := cmp.Diff(want, filesOf(t, clone, "dash-task/"+taskID)); diff != "" {
		t.Errorf("saved branch (-want +got):\n%s", diff)
	}
}

// wantUnseen checks that no object of the clone holds the text.
func wantUnseen(t *testing.T, clone, secret string) {
	t.Helper()

	if objects := git(t, clone, "cat-file", "--batch-all-objects", "--batch"); strings.Contains(objects, secret) {
		t.Errorf("the clone holds an object with %q in it", secret)
	}
}

func (b *keptBench) polledAgain() {
	b.t.Helper()
	polled := b.link.fetched()
	waitFor(b.t, "more polls", func() bool { return b.link.fetched() >= polled+4 })
}

func TestSupervisorSavesTheWorkOfAResumedMissionThatFails(t *testing.T) {
	cases := []struct {
		name string
		code string
		fail func(b *keptBench)
	}{
		{name: "the toolchain is missing", code: "toolchain_missing", fail: func(b *keptBench) { b.env.set(errors.New("claude is missing")) }},
		{name: "the runner cannot be found", code: "runner_error", fail: func(b *keptBench) {
			b.step.hook.arm(func(context.Context) error { return errors.New("node is missing") })
		}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			b := newKeptBench(t)
			b.link.reanswer = func(credentials dash.RunCredentials) dash.RunCredentials {
				credentials.GitHub = &dash.GitHubCredential{Token: fakeRunGitHubToken, Login: "octocat", ExpiresAt: time.Now().Add(time.Hour).UTC()}
				return credentials
			}
			mission, first, _ := b.rest()
			if !strings.Contains(b.file("env-"+mission+".json"), fakeRunGitHubToken) {
				t.Fatal("the run was not given the GitHub token")
			}
			leaveWork(t, first.Dir)
			before := git(t, b.repos.origin, "for-each-ref")
			tc.fail(b)

			b.server.ResumeChat(mission)

			if got := b.waitForResult().Payload; got.Failure == nil || got.Failure.Code != tc.code {
				t.Fatalf("result = %q %+v, want failed %s", got.Outcome, got.Failure, tc.code)
			}
			b.wantRemoved(mission, first.Dir)
			wantSaved(t, b.repos.clone, mission)
			wantUnseen(t, b.repos.clone, "fake-default-claude-value")
			wantUnseen(t, b.repos.clone, fakeRunGitHubToken)
			if got := git(t, b.repos.origin, "for-each-ref"); got != before {
				t.Errorf("refs of the origin = %q, want them unchanged: %q", got, before)
			}
		})
	}
}

func TestSupervisorResumesAMissionLeftForAWeekFromItsSavedWork(t *testing.T) {
	b := newKeptBench(t)
	mission, first, stop := b.rest()
	stop()
	leaveWork(t, first.Dir)
	aged := tasks.Session{At: time.Now().Add(-eightDays), CostUSD: 1.5, Turns: 7}
	if err := b.disk.Remember(t.Context(), mission, aged); err != nil {
		t.Fatal(err)
	}
	first, _ = b.entry(mission)

	clock := &movingClock{}
	b.restarted().Clock = clock.now
	b.start()
	b.said("not resumed for")
	waitFor(t, "the folder to be removed", func() bool {
		_, err := os.Stat(first.Dir)
		return errors.Is(err, fs.ErrNotExist)
	})
	clock.add(2 * time.Hour)
	b.polledAgain()

	shelved, ok := b.entry(mission)
	if diff := cmp.Diff(first, shelved, cmpopts.IgnoreFields(tasks.LedgerEntry{}, "Disposable")); !ok || diff != "" {
		t.Fatalf("entry after the expiry, held %v (-before +after):\n%s", ok, diff)
	}
	if got := strings.Count(b.output.String(), "not resumed for"); got != 1 {
		t.Errorf("shelved %d times, want once", got)
	}
	wantSaved(t, b.repos.clone, mission)

	b.server.ResumeChat(mission)
	b.lived(mission, 2)
	waitFor(t, "the mission to be resumable again", func() bool { return b.server.IsResumable(mission) })

	got, ok := b.entry(mission)
	if !ok || got.Dir != first.Dir || got.SessionID != first.SessionID || got.Disposable {
		t.Errorf("entry after the resume = %+v, %v; want the folder and session of %+v", got, ok, first)
	}
	if got.CostUSD < first.CostUSD || got.Turns < first.Turns || got.Seq <= first.Seq {
		t.Errorf("totals after the resume = %v, %d turns, seq %d; want them to carry on from %v, %d, %d",
			got.CostUSD, got.Turns, got.Seq, first.CostUSD, first.Turns, first.Seq)
	}
	b.wantWork(first.Dir)
	if content, err := os.ReadFile(filepath.Join(first.Dir, "committed.txt")); err != nil || string(content) != "committed work" {
		t.Errorf("committed.txt after the resume = %q, %v", content, err)
	}
}

func TestSupervisorStartsAMissionsSevenDaysAtTheRestartThatInterruptedIt(t *testing.T) {
	b := newKeptBench(t)
	mission, first, stop := b.rest()
	stop()
	running := tasks.Session{State: "running", At: time.Now().Add(-eightDays)}
	if err := b.disk.Remember(t.Context(), mission, running); err != nil {
		t.Fatal(err)
	}
	clock := &movingClock{}
	restart := func() func() {
		b.restarted().Clock = clock.now
		stop := b.start()
		b.polledAgain()
		return stop
	}

	stop = restart()
	clock.add(2 * time.Hour)
	b.polledAgain()
	stop()
	stop = restart()

	if _, ok := b.entry(mission); !ok {
		t.Fatal("the entry of the interrupted mission was dropped")
	}
	b.wantWork(first.Dir)

	clock.add(eightDays)

	waitFor(t, "the folder to be removed", func() bool {
		_, err := os.Stat(first.Dir)
		return errors.Is(err, fs.ErrNotExist)
	})
	stop()
	if got := filesOf(t, b.repos.clone, "dash-task/"+mission)["unpushed.txt"]; got != unpushed {
		t.Errorf("saved unpushed.txt = %q, want %q", got, unpushed)
	}
}

func TestSupervisorSavesTheWorkOfAClosedChat(t *testing.T) {
	b := newKeptBench(t)
	mission, first, _ := b.rest()
	leaveWork(t, first.Dir)

	b.wantRemovedOnceEnded(mission, first.Dir)

	wantSaved(t, b.repos.clone, mission)
}

func TestSupervisorKeepsAFolderItCannotSaveAndTriesAgainLater(t *testing.T) {
	cases := []struct {
		name string
		end  func(b *keptBench, mission string)
		// tries is how often the folder is tried before the clean-up is due.
		tries int
	}{
		{name: "a closed chat", tries: 1, end: func(b *keptBench, mission string) { b.server.EndChat(mission) }},
		{name: "a chat that failed", tries: 2, end: func(b *keptBench, mission string) {
			b.env.set(errors.New("claude is missing"))
			b.server.ResumeChat(mission)
			b.waitForResult()
		}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			b := newKeptBench(t)
			clock := &movingClock{}
			b.supervisor.Clock = clock.now
			mission, first, _ := b.rest()
			git(t, b.repos.clone, "checkout", "-b", "dash-task/"+mission)

			tc.end(b, mission)
			b.said("is checked out outside")
			b.polledAgain()
			b.polledAgain()

			if got := strings.Count(b.output.String(), "is checked out outside"); got > tc.tries {
				t.Errorf("tried %d times, want at most %d before it is due again", got, tc.tries)
			}
			if entry, ok := b.entry(mission); !ok || entry.State != "resumable" {
				t.Errorf("entry = %+v, %v; want it kept as resumable", entry, ok)
			}
			b.wantWork(first.Dir)

			git(t, b.repos.clone, "checkout", "main")
			clock.add(2 * time.Hour)

			b.wantRemoved(mission, first.Dir)
			if got := filesOf(t, b.repos.clone, "dash-task/"+mission)["unpushed.txt"]; got != unpushed {
				t.Errorf("saved unpushed.txt = %q, want %q", got, unpushed)
			}
		})
	}
}

func TestSupervisorLogsThatWorkItCannotBringBackIsStillOnItsBranch(t *testing.T) {
	b := newKeptBench(t)
	mission, first, _ := b.rest()
	if err := b.disk.Shelve(t.Context(), mission); err != nil {
		t.Fatal(err)
	}
	saved := git(t, b.repos.clone, "rev-parse", "dash-task/"+mission)
	git(t, b.repos.clone, "config", "filter.broken.smudge", "false")
	git(t, b.repos.clone, "config", "filter.broken.required", "true")
	writeFile(t, filepath.Join(b.repos.clone, ".git", "info", "attributes"), "unpushed.txt filter=broken\n")

	b.server.ResumeChat(mission)

	if got := b.waitForResult().Payload; got.Failure == nil || got.Failure.Code != "runner_error" {
		t.Errorf("result = %q %+v, want failed runner_error", got.Outcome, got.Failure)
	}
	b.said("the saved work is still on the branch dash-task/" + mission)
	if _, err := os.Lstat(first.Dir); !errors.Is(err, fs.ErrNotExist) {
		t.Errorf("Lstat(%s) = %v, want no folder", first.Dir, err)
	}
	if got := git(t, b.repos.clone, "rev-parse", "dash-task/"+mission); got != saved {
		t.Errorf("the saved branch moved from %s to %s", saved, got)
	}
}
