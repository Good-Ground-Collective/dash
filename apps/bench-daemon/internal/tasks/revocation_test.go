package tasks_test

import (
	"context"
	"errors"
	"io/fs"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// hookedLink runs its hooks around calls to Dash.
type hookedLink struct {
	tasks.Link

	beforeCredentials func()
	beforeUpdate      func(standards.TaskUpdateV1)
	// loseReply says the next result Dash takes is answered as a failed call.
	loseReply bool
	// renewal runs what is armed before a lease renewal reaches Dash.
	renewal stepHook
}

func (l *hookedLink) RenewTaskLease(ctx context.Context, taskID, claimID string) (dash.TaskLease, error) {
	_ = l.renewal.run(ctx)
	return l.Link.RenewTaskLease(ctx, taskID, claimID)
}

func (l *hookedLink) RunCredentials(ctx context.Context, taskID, claimID string) (dash.RunCredentials, error) {
	if l.beforeCredentials != nil {
		l.beforeCredentials()
	}
	return l.Link.RunCredentials(ctx, taskID, claimID)
}

func (l *hookedLink) ReportTaskUpdate(ctx context.Context, message standards.TaskUpdateV1) (dash.TaskLease, error) {
	if l.beforeUpdate != nil {
		l.beforeUpdate(message)
	}
	return l.Link.ReportTaskUpdate(ctx, message)
}

func (l *hookedLink) ReportTaskResult(ctx context.Context, message standards.TaskResultV1) error {
	err := l.Link.ReportTaskResult(ctx, message)
	if l.loseReply && err == nil {
		l.loseReply = false
		return errors.New("the link to Dash is out of reach")
	}
	return err
}

func (b *bench) hook() *hookedLink {
	hooked := &hookedLink{Link: b.link.Link}
	b.link.Link = hooked
	return hooked
}

// waitForState waits for Dash to have applied an update with the state.
func (b *bench) waitForState(state string) {
	b.t.Helper()
	waitFor(b.t, "an update saying "+state, func() bool {
		for _, update := range b.updates() {
			if string(update.Payload.State) == state {
				return true
			}
		}
		return false
	})
}

func (b *bench) wantRevoked(got standards.TaskResultV1Payload) {
	b.t.Helper()
	want := &standards.TaskResultV1PayloadFailure{Code: "credentials_revoked", Message: "the credentials of this run were revoked"}
	if diff := cmp.Diff(want, got.Failure); got.Outcome != standards.TaskResultV1PayloadOutcomeFailed || diff != "" {
		b.t.Errorf("result = %q, failure (-want +got):\n%s", got.Outcome, diff)
	}
}

func (b *bench) release(taskID string) {
	b.t.Helper()
	keep(b.out, "release-"+taskID, "")
}

func TestSupervisorStopsARunWhoseCredentialsWereRevoked(t *testing.T) {
	for _, kind := range []string{"research", "chat"} {
		t.Run(kind, func(t *testing.T) {
			b := newBench(t, "revoked-then-idle")
			b.supervisor.CancelGrace = time.Hour
			taskID := b.server.QueueAgentTask("Review it", kind, testAgentID, agentCredentials())
			b.start()
			b.waitForState("running")

			b.server.RevokeTaskCredentials(taskID)

			b.wantRevoked(b.waitForResult().Payload)
			if got := b.file("cancel-" + taskID + ".json"); !strings.Contains(got, `"reason":"credentials_revoked"`) {
				t.Errorf("cancel line = %q, want reason credentials_revoked", got)
			}
			if got := b.file("token-at-cancel-" + taskID + ".txt"); got != "no token" {
				t.Errorf("the run had %q when told to stop, want no token", got)
			}
		})
	}
}

func TestSupervisorStartsNoRunnerWhenTheCredentialsAreRevokedDuringPreparation(t *testing.T) {
	cases := []struct {
		name string
		arm  func(b *bench, taskID *string)
	}{
		{"heard in a lease answer", func(b *bench, taskID *string) {
			b.workspaces.prepareDelay = time.Hour
			b.workspaces.onPrepare = func() { b.server.RevokeTaskCredentials(*taskID) }
		}},
		{"heard from the credentials route", func(b *bench, taskID *string) {
			b.supervisor.LeaseEvery = time.Hour
			b.supervisor.CredentialsRetry = time.Hour
			b.hook().beforeCredentials = func() { b.server.RevokeTaskCredentials(*taskID) }
		}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			b := newBench(t, "done")
			var taskID string
			tc.arm(b, &taskID)
			taskID = b.server.QueueAgentTask("Review it", "research", testAgentID, agentCredentials())
			b.start()

			b.wantRevoked(b.waitForResult().Payload)

			if started := b.runner.started(); started != 0 {
				t.Errorf("started %d runners, want 0", started)
			}
		})
	}
}

func TestSupervisorStopsTheRunWhenARefreshSaysTheCredentialsWereRevoked(t *testing.T) {
	for _, behaviour := range []string{"waiting-for-cancel", "leave-when-token-gone"} {
		t.Run(behaviour, func(t *testing.T) {
			b, clock, credentials := newRefreshBench(t, behaviour, time.Hour)
			b.supervisor.LeaseEvery = time.Hour
			b.supervisor.CancelGrace = time.Hour
			taskID := b.server.QueueAgentTask("Review it", "research", testAgentID, credentials)
			b.start()
			path := b.tokenPath(taskID)
			if behaviour == "waiting-for-cancel" {
				b.waitForState("waiting-on-you")
			}

			b.server.RevokeTaskCredentials(taskID)
			clock.advance(55 * time.Minute)

			b.wantRevoked(b.waitForResult().Payload)
			if _, err := os.Stat(path); !errors.Is(err, fs.ErrNotExist) {
				t.Errorf("the token file after the revocation: %v, want it gone", err)
			}
			if got := b.link.fetchedCredentials(); got != 2 {
				t.Errorf("fetched credentials %d times, want the first and the refused one", got)
			}
		})
	}
}

func TestSupervisorReportsCancelledWhenTheCredentialsAreRevokedAndTheOwnerCancels(t *testing.T) {
	cases := []struct {
		name          string
		first, second func(b *bench, taskID string)
		wantReason    string
	}{
		{
			"revoked then cancelled",
			func(b *bench, taskID string) { b.server.RevokeTaskCredentials(taskID) },
			func(b *bench, taskID string) { b.server.RequestTaskCancel(taskID) },
			"credentials_revoked",
		},
		{
			"cancelled then revoked",
			func(b *bench, taskID string) { b.server.RequestTaskCancel(taskID) },
			func(b *bench, taskID string) { b.server.RevokeTaskCredentials(taskID) },
			"owner",
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			b := newBench(t, "cancel-then-release")
			b.supervisor.CancelGrace = time.Hour
			taskID := b.server.QueueChat("Are you there?")
			b.start()
			b.waitForState("running")

			tc.first(b, taskID)
			if got := b.file("cancel-" + taskID + ".json"); !strings.Contains(got, `"reason":"`+tc.wantReason+`"`) {
				t.Errorf("cancel line = %q, want reason %s", got, tc.wantReason)
			}
			tc.second(b, taskID)
			renewed := b.link.renewed()
			waitFor(t, "the second answer to be read", func() bool { return b.link.renewed() >= renewed+3 })
			b.release(taskID)

			if got := b.waitForResult().Payload; got.Outcome != standards.TaskResultV1PayloadOutcomeCancelled {
				t.Errorf("result = %q %+v, want cancelled", got.Outcome, got.Failure)
			}
			waitFor(t, "the chat's folder to be released", func() bool { return b.workspaces.wasReleased(taskID) })
		})
	}
}

func TestSupervisorReportsTheTotalsOfAnIdleLineWhenTheCredentialsAreRevoked(t *testing.T) {
	b := newKeptBench(t)
	b.runner.behaviour = "idle-line-then-wait"
	chat := b.server.QueueChat("Are you there?")
	var kept tasks.LedgerEntry
	b.link.beforeResult = func() { kept, _ = b.entry(chat) }
	b.start()
	b.waitForState("waiting-on-you")

	b.server.RevokeTaskCredentials(chat)

	got := b.waitForResult().Payload
	b.wantRevoked(got)
	wantTotals(t, "the result", got.CostUsd, got.NumTurns, 0.5, 3)
	if kept.State != "resumable" || kept.CostUSD != 0.5 || kept.Turns != 3 || kept.SessionID != "session-1" {
		t.Errorf("entry when the result was sent = %+v, want resumable with session-1, 0.5 and 3 turns", kept)
	}
}

func wantTotals(t *testing.T, of string, cost *float64, turns *int, wantCost float64, wantTurns int) {
	t.Helper()
	if cost == nil || turns == nil || *cost != wantCost || *turns != wantTurns {
		t.Errorf("totals of %s = %v and %v, want %v and %d turns", of, cost, turns, wantCost, wantTurns)
	}
}

func TestSupervisorResumesARevokedChatOnItsBench(t *testing.T) {
	cases := []struct {
		name    string
		mission bool
		// arm sets up what goes wrong, before the revocation.
		arm func(b *keptBench, taskID string, hooked *hookedLink)
		// finish runs once the revocation has been asked for.
		finish func(b *keptBench, taskID string)
	}{
		{name: "a mission", mission: true},
		{name: "a chat", finish: func(b *keptBench, taskID string) {
			waitFor(b.t, "the chat to be resumable", func() bool { return b.server.IsResumable(taskID) })
			b.server.ResumeChat(taskID)
		}},
		{name: "a mission whose lease lapses before the report", mission: true, arm: func(b *keptBench, taskID string, _ *hookedLink) {
			b.link.beforeResult = func() { b.server.ExpireTaskLease(taskID) }
		}},
		{name: "a mission whose report is never delivered", mission: true,
			arm: func(b *keptBench, _ string, _ *hookedLink) { b.link.resultFailures = 5 },
			finish: func(b *keptBench, taskID string) {
				b.said("could not report the result")
				b.server.ExpireTaskLease(taskID)
			}},
		{name: "a mission whose reply to the report is lost", mission: true, arm: func(_ *keptBench, _ string, hooked *hookedLink) {
			hooked.loseReply = true
		}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			b := newKeptBench(t)
			b.runner.behaviour = "idle-revoked-then-idle"
			hooked := b.hook()
			var taskID string
			if tc.mission {
				taskID = b.server.QueueMission("Run the epic.", epicMission(1))
			} else {
				taskID = b.server.QueueChat("Are you there?")
			}
			if tc.arm != nil {
				tc.arm(b, taskID, hooked)
			}
			b.start()
			waitFor(t, "the first life to be resumable", func() bool { return b.server.IsResumable(taskID) })
			b.server.ResumeChat(taskID)
			b.waitForState("running")
			first, ok := b.entry(taskID)
			if !ok {
				t.Fatal("the running chat has no ledger entry")
			}
			b.write(first.Dir)

			b.server.RevokeTaskCredentials(taskID)
			if tc.finish != nil {
				tc.finish(b, taskID)
			}

			b.lived(taskID, 3)
			waitFor(t, "the resumed chat to be resumable", func() bool { return b.server.IsResumable(taskID) })
			got, ok := b.entry(taskID)
			if !ok || got.Dir != first.Dir || got.SessionID != "session-1" || got.CostUSD != 0.5 || got.Turns != 5 {
				t.Errorf("entry after the resume = %+v, %v; want the folder of %+v, session-1, 0.5 and 5 turns", got, ok, first)
			}
			b.wantWork(first.Dir)
		})
	}
}

func TestSupervisorKeepsARevokedChatsFolderWhenTheLeaseIsLostWhileItStops(t *testing.T) {
	b := newKeptBench(t)
	b.runner.behaviour = "cancel-then-release"
	b.supervisor.CancelGrace = time.Hour
	ended := b.runs()
	chat := b.server.QueueChat("Are you there?")
	b.start()
	b.waitForState("running")
	first, _ := b.entry(chat)
	b.write(first.Dir)

	b.server.RevokeTaskCredentials(chat)
	b.file("cancel-" + chat + ".json")
	b.server.ExpireTaskLease(chat)
	renewed := b.link.renewed()
	waitFor(t, "the lost lease to be heard", func() bool { return b.link.renewed() >= renewed+3 })
	b.release(chat)

	ended()
	if entry, ok := b.entry(chat); !ok || entry.State != "resumable" {
		t.Errorf("entry = %+v, %v; want it kept as resumable", entry, ok)
	}
	b.wantWork(first.Dir)
	if results := b.server.TaskResults(); len(results) != 0 {
		t.Errorf("reported %d results after the lease was lost, want 0", len(results))
	}
}

func TestSupervisorLeavesAChatAlreadyResumableAsItIsWhenTheAnswerSaysRevoked(t *testing.T) {
	b := newBench(t, "idle-exit")
	b.supervisor.LeaseEvery = time.Hour
	var chat string
	b.hook().beforeUpdate = func(message standards.TaskUpdateV1) {
		if message.Payload.State == "resumable" {
			b.server.RevokeTaskCredentials(chat)
		}
	}
	chat = b.server.QueueChat("Are you there?")
	stop := b.start()

	waitFor(t, "the chat to be reported resumable", func() bool {
		return strings.Contains(b.output.String(), "reported resumable")
	})
	stop()

	if log := b.output.String(); strings.Contains(log, "stopping") {
		t.Errorf("log = %q, want nothing said of stopping", log)
	}
	if results := b.server.TaskResults(); len(results) != 0 {
		t.Errorf("reported %d results, want none", len(results))
	}
	if b.workspaces.wasReleased(chat) {
		t.Error("the resumable chat's folder was released")
	}
}

func TestSupervisorKeepsTheResultOfARunnerThatHadFinishedWhenTheCredentialsAreRevoked(t *testing.T) {
	cases := []struct {
		name      string
		delivered bool
	}{
		{"delivered", true},
		{"undelivered", false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			b := newKeptBench(t)
			b.runner.behaviour = "done-then-wait"
			if !tc.delivered {
				b.link.resultFailures = 5
			}
			ended := b.runs()
			chat := b.server.QueueChat("Are you there?")
			b.start()
			b.waitForState("waiting-on-you")
			first, _ := b.entry(chat)

			b.server.RevokeTaskCredentials(chat)

			if !tc.delivered {
				b.said("could not report the result")
				b.server.ExpireTaskLease(chat)
				ended()
				got, ok := b.entry(chat)
				if _, err := os.Stat(first.Dir); err != nil || !ok || got.State != "resumable" {
					t.Errorf("entry = %+v, %v and folder %v; want both kept as resumable", got, ok, err)
				}
				return
			}
			if got := b.waitForResult().Payload; got.Outcome != standards.TaskResultV1PayloadOutcomeDone {
				t.Errorf("result = %q %+v, want done", got.Outcome, got.Failure)
			}
			waitFor(t, "the folder and entry to be removed", func() bool {
				_, held := b.entry(chat)
				_, err := os.Stat(first.Dir)
				return !held && errors.Is(err, fs.ErrNotExist)
			})
		})
	}
}

func TestSupervisorKeepsADoneItsRunnerWroteWhileTheAnswerThatRevokesWasAwaited(t *testing.T) {
	b := newBench(t, "done-on-release")
	hooked := b.hook()
	taskID := b.server.QueueAgentTask("Review it", "research", testAgentID, agentCredentials())
	b.start()
	b.waitForState("running")

	hooked.renewal.arm(func(context.Context) error {
		b.release(taskID)
		b.file("finished-" + taskID)
		time.Sleep(200 * time.Millisecond)
		b.server.RevokeTaskCredentials(taskID)
		return nil
	})

	got := b.waitForResult().Payload
	if got.Outcome != standards.TaskResultV1PayloadOutcomeDone || got.Answer == nil || *got.Answer != "Finished." {
		t.Errorf("result = %q %+v, want done with the answer", got.Outcome, got.Failure)
	}
}

func TestSupervisorReportsARevocationWhenTheRunnerFinishesOnceAskedToStop(t *testing.T) {
	b := newBench(t, "done-after-cancel")
	b.supervisor.CancelGrace = time.Hour
	taskID := b.server.QueueAgentTask("Review it", "research", testAgentID, agentCredentials())
	b.start()
	b.waitForState("running")

	b.server.RevokeTaskCredentials(taskID)

	got := b.waitForResult().Payload
	b.wantRevoked(got)
	if got.Answer != nil {
		t.Errorf("answer = %q, want none", *got.Answer)
	}
}
