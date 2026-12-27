package tasks_test

import (
	"context"
	"errors"
	"io/fs"
	"os"
	"slices"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
)

// runs counts the runs the bench has going, and answers a function that waits
// until the run the test has seen start has ended, its folder dealt with. It is
// called before the bench starts.
func (b *bench) runs() (ended func()) {
	busy := &tasks.Busy{}
	b.supervisor.Busy = busy
	return func() {
		b.t.Helper()
		waitFor(b.t, "the run to have ended", func() bool { return busy.Running() == 0 })
	}
}

// claimOnce keeps the bench from claiming the task a second time.
func (b *bench) claimOnce(taskID string) {
	b.link.mu.Lock()
	defer b.link.mu.Unlock()
	b.link.refuse = map[string]bool{taskID: true}
}

// wantRemovedOnceEnded ends the chat in Dash and waits for the bench to remove
// its folder and entry.
func (b *keptBench) wantRemovedOnceEnded(chat, dir string) {
	b.t.Helper()
	b.server.EndChat(chat)
	b.wantRemoved(chat, dir)
}

func (b *keptBench) wantRemoved(chat, dir string) {
	b.t.Helper()
	waitFor(b.t, "the folder and entry to be removed", func() bool {
		_, held := b.entry(chat)
		_, err := os.Stat(dir)
		return !held && errors.Is(err, fs.ErrNotExist)
	})
}

func TestSupervisorKeepsAChatsFolderWhenItOnlyHearsThatTheLeaseIsLost(t *testing.T) {
	cases := []struct {
		name             string
		mission, revoked bool
	}{
		{name: "a revoked chat", revoked: true},
		{name: "a revoked mission", mission: true, revoked: true},
		{name: "a mission that lost its lease", mission: true},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			b := newKeptBench(t)
			b.runner.behaviour = "idle-line-then-wait"
			hooked := b.hook()
			ended := b.runs()
			var taskID string
			if tc.mission {
				taskID = b.server.QueueMission("Run the epic.", epicMission(1))
			} else {
				taskID = b.server.QueueChat("Are you there?")
			}
			b.start()
			b.waitForState("waiting-on-you")
			first, _ := b.entry(taskID)
			b.write(first.Dir)
			b.claimOnce(taskID)

			hooked.renewal.arm(func(context.Context) error {
				if tc.revoked {
					b.server.RevokeTaskCredentials(taskID)
				}
				b.server.ExpireTaskLease(taskID)
				return nil
			})
			ended()

			got, ok := b.entry(taskID)
			if !ok || got.State != "resumable" || got.SessionID != "session-1" || got.CostUSD != 0.5 || got.Turns != 3 || got.Seq != 2 {
				t.Errorf("entry = %+v, %v; want resumable with session-1, 0.5, 3 turns and seq 2", got, ok)
			}
			b.wantWork(first.Dir)
			if results := b.server.TaskResults(); len(results) != 0 {
				t.Errorf("reported %d results, want none", len(results))
			}
			b.wantRemovedOnceEnded(taskID, first.Dir)
		})
	}
}

func TestSupervisorKeepsTheFolderOfAChatDashResumesDespiteItsResult(t *testing.T) {
	cases := []struct {
		name      string
		behaviour string
		code      string
	}{
		{"the Claude token was refused", "claude-refused-then-idle", "claude_auth_failed"},
		{"the runner gave up unasked", "cancelled-unasked-then-idle", ""},
	}
	for _, tc := range cases {
		for _, marked := range []bool{true, false} {
			name := tc.name + " in an unmarked chat"
			if marked {
				name = tc.name + " in a marked chat"
			}
			t.Run(name, func(t *testing.T) {
				b := newKeptBench(t)
				b.runner.behaviour = tc.behaviour
				b.supervisor.LeaseEvery = time.Hour
				b.server.HideOpenChats(true)
				ended := b.runs()
				chat := b.server.QueueChat("Are you there?")
				b.start()
				t.Cleanup(func() { b.release(chat) })
				b.waitForState("running")
				first, _ := b.entry(chat)
				b.write(first.Dir)

				if marked {
					b.server.RevokeTaskCredentials(chat)
				}
				b.release(chat)
				got := b.waitForResult().Payload
				ended()

				code := ""
				if got.Failure != nil {
					code = got.Failure.Code
				}
				if code != tc.code {
					t.Errorf("result = %q %q, want failure code %q", got.Outcome, code, tc.code)
				}
				if entry, ok := b.entry(chat); !ok || entry.State != "resumable" || entry.SessionID != "session-1" {
					t.Errorf("entry = %+v, %v; want it kept as resumable with session-1", entry, ok)
				}
				b.wantWork(first.Dir)
				if !marked {
					b.server.HideOpenChats(false)
					b.wantRemoved(chat, first.Dir)
					return
				}
				b.server.ResumeChat(chat)
				b.lived(chat, 2)
				waitFor(t, "the resumed chat to be resumable", func() bool { return b.server.IsResumable(chat) })
				b.wantWork(first.Dir)
			})
		}
	}
}

func TestSupervisorKeepsAChatsFolderWhenItIsRefusedCredentials(t *testing.T) {
	for _, marked := range []bool{true, false} {
		name := "an unmarked chat"
		if marked {
			name = "a marked chat"
		}
		t.Run(name, func(t *testing.T) {
			b := newKeptBench(t)
			link := &failingCredentials{Link: b.link.Link}
			b.link.Link = link
			var asking stepHook
			b.hook().beforeCredentials = func() { _ = asking.run(t.Context()) }
			b.supervisor.LeaseEvery = time.Hour
			b.supervisor.CredentialsRetry = time.Millisecond
			ended := b.runs()
			chat, first, _ := b.rest()
			ended()
			b.server.HideOpenChats(true)
			link.fail(errors.New("Dash refused to give the run its credentials"))
			if marked {
				asking.arm(func(context.Context) error {
					b.server.RevokeTaskCredentials(chat)
					return nil
				})
			}
			b.link.beforeResult = func() { link.fail(nil) }

			b.server.ResumeChat(chat)
			got := b.waitForResult().Payload
			ended()

			if got.Failure == nil || got.Failure.Code != "credentials_unavailable" {
				t.Errorf("result = %q %+v, want failed credentials_unavailable", got.Outcome, got.Failure)
			}
			if !marked {
				if entry, ok := b.entry(chat); !ok || entry.State != "resumable" {
					t.Errorf("entry = %+v, %v; want it kept as resumable", entry, ok)
				}
				b.wantWork(first.Dir)
				b.server.HideOpenChats(false)
				b.wantRemoved(chat, first.Dir)
				return
			}
			b.lived(chat, 2)
			waitFor(t, "the resumed mission to be resumable", func() bool { return b.server.IsResumable(chat) })
			b.wantWork(first.Dir)
		})
	}
}

func TestSupervisorLeavesAnOfferAloneWhileAnEarlierLifeOfTheTaskIsRunning(t *testing.T) {
	cases := []struct {
		name    string
		mission bool
	}{
		{"a revoked chat", false},
		{"a mission that lost its lease", true},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			b := newKeptBench(t)
			b.runner.behaviour = "held-then-idle"
			b.supervisor.CancelGrace = time.Hour
			var taskID string
			if tc.mission {
				taskID = b.server.QueueMission("Run the epic.", epicMission(1))
			} else {
				taskID = b.server.QueueChat("Are you there?")
			}
			b.start()
			t.Cleanup(func() { b.release(taskID) })
			b.waitForState("running")
			first, _ := b.entry(taskID)
			b.write(first.Dir)

			want := []string{taskID}
			if tc.mission {
				b.server.ExpireTaskLease(taskID)
				b.server.RequeueLapsedMission(taskID)
				b.file("cancel-" + taskID + ".json")
			} else {
				b.server.RevokeTaskCredentials(taskID)
				b.file("cancel-" + taskID + ".json")
				b.server.ExpireTaskLease(taskID)
				b.server.ResumeChat(taskID)
				behind := b.server.QueueTask("Why?")
				t.Cleanup(func() { b.release(behind) })
				want = append(want, behind)
				waitFor(t, "the task behind it to be claimed", func() bool { return slices.Contains(b.link.claimed(), behind) })
				b.file("start-" + behind + ".json")
			}
			polled := b.link.fetched()
			waitFor(t, "more polls", func() bool { return b.link.fetched() >= polled+3 })
			if diff := cmp.Diff(want, b.link.claimed()); diff != "" {
				t.Errorf("claims while the first life ran (-want +got):\n%s", diff)
			}
			b.release(taskID)

			b.lived(taskID, 2)
			waitFor(t, "the second life to be resumable", func() bool { return b.server.IsResumable(taskID) })
			if got, ok := b.entry(taskID); !ok || got.ClaimID != "claim-"+taskID+"-2" || got.Dir != first.Dir {
				t.Errorf("entry = %+v, %v; want the second claim's, in %s", got, ok, first.Dir)
			}
			b.wantWork(first.Dir)
		})
	}
}

func TestSupervisorRecordsAChatRevokedDuringPreparationAsResumable(t *testing.T) {
	cases := []struct {
		name    string
		mission bool
	}{
		{"a chat", false},
		{"a mission", true},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			b := newKeptBench(t)
			ended := b.runs()
			var taskID string
			if tc.mission {
				taskID = b.server.QueueMission("Run the epic.", epicMission(1))
			} else {
				taskID = b.server.QueueChat("Are you there?")
			}
			b.step.hook.arm(func(ctx context.Context) error {
				b.claimOnce(taskID)
				b.server.RevokeTaskCredentials(taskID)
				<-ctx.Done()
				return ctx.Err()
			})
			var reported tasks.LedgerEntry
			b.link.beforeResult = func() { reported, _ = b.entry(taskID) }
			b.start()

			b.wantRevoked(b.waitForResult().Payload)
			ended()

			if reported.State != "resumable" || reported.ClaimID != "claim-"+taskID {
				t.Errorf("entry when the result was sent = %+v, want resumable under claim-%s", reported, taskID)
			}
			got, ok := b.entry(taskID)
			if !ok || got.State != "resumable" {
				t.Errorf("entry after the run = %+v, %v; want it kept as resumable", got, ok)
			}
			if _, err := os.Stat(got.Dir); err != nil {
				t.Errorf("the folder after the run: %v, want it kept", err)
			}
			if started := b.runner.started(); started != 0 {
				t.Errorf("started %d runners, want 0", started)
			}
		})
	}
}
