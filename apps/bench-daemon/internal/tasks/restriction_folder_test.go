package tasks_test

import (
	"context"
	"os"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
)

// queueRestricted queues a chat, or a mission, started by a person who did not
// pair the bench.
func (b *keptBench) queueRestricted(mission bool) string {
	if !mission {
		return b.server.QueuePersonalTask("Are you there?", "chat", restrictedCredentials())
	}
	return b.server.QueuePersonalMission("Run the epic.", epicMission(1), restrictedCredentials())
}

func TestSupervisorKeepsTheFolderOfAChatStoppedBeforeItsRestrictionIsConfirmed(t *testing.T) {
	cases := []struct {
		name             string
		mission, revoked bool
	}{
		{name: "a revoked chat", revoked: true},
		{name: "a revoked mission", mission: true, revoked: true},
		{name: "a chat that lost its lease"},
		{name: "a mission that lost its lease", mission: true},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			b := newKeptBench(t)
			b.runner.behaviour = unconfirmedUntilCancel
			b.server.HideOpenChats(true)
			hooked := b.hook()
			ended := b.runs()
			taskID := b.queueRestricted(tc.mission)
			b.start()
			if _, start := b.runnerFiles(taskID); start["protocol"] != float64(2) {
				t.Fatalf("start line = %v, want a restricted run", start)
			}
			first, _ := b.entry(taskID)
			b.write(first.Dir)
			b.claimOnce(taskID)

			hooked.renewal.arm(func(context.Context) error {
				if tc.revoked {
					b.server.RevokeTaskCredentials(taskID)
				} else {
					b.server.ExpireTaskLease(taskID)
				}
				return nil
			})
			if tc.revoked {
				b.wantRevoked(b.waitForResult().Payload)
			}
			ended()

			if got, ok := b.entry(taskID); !ok || got.State != "resumable" || got.Dir != first.Dir {
				t.Errorf("entry = %+v, %v; want it kept as resumable in %s", got, ok, first.Dir)
			}
			b.wantWork(first.Dir)
			if results := b.server.TaskResults(); !tc.revoked && len(results) != 0 {
				t.Errorf("reported %d results, want none", len(results))
			}
			b.server.HideOpenChats(false)
			b.wantRemovedOnceEnded(taskID, first.Dir)
		})
	}
}

func TestSupervisorRemovesTheFolderOfARefusedRestrictionOnceDashHasTheResult(t *testing.T) {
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
			b.runner.behaviour = unconfirmedGarbage
			b.supervisor.CancelGrace = time.Hour
			b.server.HideOpenChats(true)
			taskID := b.queueRestricted(tc.mission)
			var reported tasks.LedgerEntry
			b.link.beforeResult = func() {
				reported, _ = b.entry(taskID)
				if _, err := os.Stat(reported.Dir); err != nil {
					t.Errorf("the folder when the result was sent: %v, want it kept until then", err)
				}
			}
			b.start()

			got := b.waitForResult().Payload

			if got.Failure == nil || got.Failure.Code != "runner_error" {
				t.Errorf("result = %q %+v, want failed runner_error", got.Outcome, got.Failure)
			}
			if reported.State != "resumable" {
				t.Errorf("entry when the result was sent = %+v, want resumable", reported)
			}
			b.wantRemoved(taskID, reported.Dir)
		})
	}
}
