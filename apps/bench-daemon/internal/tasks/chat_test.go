package tasks_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

func runnerFolder(t *testing.T, b *bench, taskID string) string {
	t.Helper()

	var env struct{ Cwd string }
	if err := json.Unmarshal([]byte(b.file("env-"+taskID+".json")), &env); err != nil {
		t.Fatalf("decode the environment of %s: %v", taskID, err)
	}
	return env.Cwd
}

func updateStates(b *bench) []string {
	var states []string
	for _, update := range b.updates() {
		states = append(states, update.Payload.State)
	}
	return states
}

func TestSupervisorReportsAnIdleChatResumableFreesItsSlotAndKeepsItsFolder(t *testing.T) {
	b := newBench(t, "idle-exit")
	busy := &tasks.Busy{}
	b.supervisor.Busy = busy
	chat := b.server.QueueChat("Are you there?")
	b.start()

	waitFor(t, "the chat to be reported resumable", func() bool { return b.server.IsResumable(chat) })
	waitFor(t, "the chat to give up its slot", func() bool { return busy.Running() == 0 })

	updates := b.updates()
	last := updates[len(updates)-1].Payload
	if last.State != "resumable" || last.SessionID == nil || *last.SessionID != "session-1" {
		t.Errorf("last update = state %q session %v, want resumable with session-1", last.State, last.SessionID)
	}
	if got := b.server.TaskResults(); len(got) != 0 {
		t.Errorf("results = %s, want none for a chat that can resume", got)
	}
	if b.workspaces.wasReleased(chat) {
		t.Errorf("the folder of %s was released, want it kept while the chat can resume", chat)
	}
	if _, err := os.Stat(runnerFolder(t, b, chat)); err != nil {
		t.Errorf("Stat(chat folder) = %v, want it kept", err)
	}
}

func TestSupervisorResumesAChatInItsFolderWithTheSessionAndThenReleasesIt(t *testing.T) {
	b := newBench(t, "idle-then-done")
	chat := b.server.QueueChat("Are you there?")
	b.start()
	waitFor(t, "the chat to be reported resumable", func() bool { return b.server.IsResumable(chat) })
	first := runnerFolder(t, b, chat)

	b.server.ResumeChat(chat)
	got := b.waitForResult().Payload

	if got.TaskID != chat || got.Outcome != standards.TaskResultV1PayloadOutcomeDone || got.ClaimID != "claim-"+chat+"-2" {
		t.Errorf("result = %q %q claim %q, want %s done under its second claim", got.TaskID, got.Outcome, got.ClaimID, chat)
	}
	if second := runnerFolder(t, b, chat); second != first {
		t.Errorf("resumed runner folder = %q, want the first one, %q", second, first)
	}
	type startFields struct {
		Kind            string
		ResumeSessionID string
		IdleTimeoutMs   int
	}
	var start startFields
	if err := json.Unmarshal([]byte(b.file("start-"+chat+".json")), &start); err != nil {
		t.Fatalf("decode the start line: %v", err)
	}
	want := startFields{Kind: "chat", ResumeSessionID: "session-1", IdleTimeoutMs: 300000}
	if diff := cmp.Diff(want, start); diff != "" {
		t.Errorf("start line (-want +got):\n%s", diff)
	}
	type totals struct {
		CostUsd  *float64
		NumTurns *int
	}
	wantTotals := totals{CostUsd: new(0.75), NumTurns: new(5)}
	if diff := cmp.Diff(wantTotals, totals{got.CostUsd, got.NumTurns}); diff != "" {
		t.Errorf("result cost and turns (-want +got), want the latest life's cost and the turns of both lives:\n%s", diff)
	}
	waitFor(t, "the chat's folder to be released", func() bool { return b.workspaces.wasReleased(chat) })
	if _, err := os.Stat(first); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("Stat(chat folder) = %v, want it gone once the chat is closed", err)
	}
}

func TestSupervisorReleasesAChatFolderWhenTheChatEnds(t *testing.T) {
	cases := []struct {
		name      string
		behaviour string
		end       func(b *bench, chat string)
		wantCode  string
		want      standards.TaskResultV1PayloadOutcome
	}{
		{
			name:      "cancelled",
			behaviour: "wait-for-cancel",
			end:       func(b *bench, chat string) { b.server.RequestTaskCancel(chat) },
			want:      standards.TaskResultV1PayloadOutcomeCancelled,
		},
		{name: "failed", behaviour: "failed", want: standards.TaskResultV1PayloadOutcomeFailed, wantCode: "plugin_error"},
		{name: "closed", behaviour: "done", want: standards.TaskResultV1PayloadOutcomeDone},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			b := newBench(t, tc.behaviour)
			chat := b.server.QueueChat("Are you there?")
			b.start()
			if tc.end != nil {
				b.file("start-" + chat + ".json")
				tc.end(b, chat)
			}

			got := b.waitForResult().Payload

			if got.Outcome != tc.want || (tc.wantCode != "" && (got.Failure == nil || got.Failure.Code != tc.wantCode)) {
				t.Errorf("result = %q %+v, want %q %s", got.Outcome, got.Failure, tc.want, tc.wantCode)
			}
			waitFor(t, "the chat's folder to be released", func() bool { return b.workspaces.wasReleased(chat) })
		})
	}
}

func TestSupervisorStopsTasksByTheLimitTheirKindHas(t *testing.T) {
	cases := []struct {
		name      string
		chat      bool
		behaviour string
		limits    standards.TaskAssignedV1PayloadLimits
		wantState standards.TaskResultV1PayloadOutcome
		wantCode  string
	}{
		{
			name:      "a research task stops at its maxRunSeconds",
			behaviour: "wait-for-cancel",
			limits:    standards.TaskAssignedV1PayloadLimits{MaxRunSeconds: 1, PermissionWaitSeconds: 900},
			wantState: standards.TaskResultV1PayloadOutcomeFailed,
			wantCode:  "time_limit",
		},
		{
			name:      "a chat is not stopped at its maxRunSeconds while it writes",
			chat:      true,
			behaviour: "chatty",
			limits:    standards.TaskAssignedV1PayloadLimits{MaxRunSeconds: 1, PermissionWaitSeconds: 900, SilenceLimitSeconds: new(3)},
			wantState: standards.TaskResultV1PayloadOutcomeDone,
		},
		{
			name:      "a chat stops after its silence limit",
			chat:      true,
			behaviour: "wait-for-cancel",
			limits:    standards.TaskAssignedV1PayloadLimits{MaxRunSeconds: 1800, PermissionWaitSeconds: 900, SilenceLimitSeconds: new(1)},
			wantState: standards.TaskResultV1PayloadOutcomeFailed,
			wantCode:  "silence_limit",
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			b := newBench(t, tc.behaviour)
			b.supervisor.LimitGrace = 10 * time.Millisecond
			b.link.limits = &tc.limits
			if tc.chat {
				b.server.QueueChat("Are you there?")
			} else {
				b.server.QueueTask("Take your time.")
			}
			b.start()

			got := b.waitForResult().Payload

			if got.Outcome != tc.wantState || (tc.wantCode != "" && (got.Failure == nil || got.Failure.Code != tc.wantCode)) {
				t.Errorf("result = %q %+v, want %q %s", got.Outcome, got.Failure, tc.wantState, tc.wantCode)
			}
		})
	}
}

func seedChat(t *testing.T, root string, entry tasks.LedgerEntry) {
	t.Helper()

	if err := os.MkdirAll(entry.Dir, 0o700); err != nil {
		t.Fatalf("MkdirAll(%s) failed: %v", entry.Dir, err)
	}
	if err := (&tasks.Ledger{Path: filepath.Join(root, "ledger.json")}).Add(entry); err != nil {
		t.Fatalf("Add(%+v) failed: %v", entry, err)
	}
}

func chatEntry(root, taskID, state string) tasks.LedgerEntry {
	return tasks.LedgerEntry{
		TaskID:    taskID,
		Dir:       filepath.Join(root, taskID),
		Kind:      "chat",
		ClaimID:   "claim-" + taskID,
		SessionID: "session-1",
		State:     state,
		UpdatedAt: time.Now().UTC(),
	}
}

func chatLedger(t *testing.T, root string) []tasks.LedgerEntry {
	t.Helper()

	entries, err := (&tasks.Ledger{Path: filepath.Join(root, "ledger.json")}).Entries()
	if err != nil {
		t.Fatalf("Entries() failed: %v", err)
	}
	return entries
}

func TestSupervisorKeepsAResumableChatAndItsFolderAcrossARestart(t *testing.T) {
	b, _, root := scratchBench(t, "done")
	b.server.HideOpenChats(true)
	kept := chatEntry(root, "task-kept", "resumable")
	seedChat(t, root, kept)
	b.server.QueueTask("Asked after the restart.")
	b.start()
	b.waitForResult()
	waitFor(t, "the finished task's folder to leave the ledger", func() bool { return len(chatLedger(t, root)) == 1 })

	got := chatLedger(t, root)

	if diff := cmp.Diff([]tasks.LedgerEntry{kept}, got); diff != "" {
		t.Errorf("ledger after the restart (-want +got):\n%s", diff)
	}
	if _, err := os.Stat(kept.Dir); err != nil {
		t.Errorf("Stat(%s) = %v, want the chat's folder kept", kept.Dir, err)
	}
}

func TestSupervisorReportsAChatThatWasRunningResumableNeverInterrupted(t *testing.T) {
	b, _, root := scratchBench(t, "done")
	chat := b.server.QueueChat("Held when the daemon died.")
	if _, err := b.link.Link.ClaimTask(t.Context(), chat); err != nil {
		t.Fatalf("ClaimTask(%s) failed: %v", chat, err)
	}
	entry := chatEntry(root, chat, "running")
	seedChat(t, root, entry)
	b.start()

	waitFor(t, "the chat to be reported resumable", func() bool { return b.server.IsResumable(chat) })

	if diff := cmp.Diff([]string{"resumable"}, updateStates(b)); diff != "" {
		t.Errorf("update states (-want +got):\n%s", diff)
	}
	if results := b.server.TaskResults(); len(results) != 0 {
		t.Errorf("results = %s, want none for a chat that can resume", results)
	}
	got := chatLedger(t, root)
	if len(got) != 1 {
		t.Fatalf("chatLedger() = %+v, want one entry", got)
	}
	want := entry
	want.State = "resumable"
	want.UpdatedAt = got[0].UpdatedAt
	want.Seq = got[0].Seq
	if diff := cmp.Diff([]tasks.LedgerEntry{want}, got); diff != "" {
		t.Errorf("ledger, want the chat kept resumable with no runner (-want +got):\n%s", diff)
	}
	if _, err := os.Stat(entry.Dir); err != nil {
		t.Errorf("Stat(%s) = %v, want the chat's folder kept", entry.Dir, err)
	}
}

func TestSupervisorRemovesAResumableChatNobodyPickedUpForSevenDays(t *testing.T) {
	b, _, root := scratchBench(t, "done")
	stale := chatEntry(root, "task-stale", "resumable")
	stale.UpdatedAt = time.Now().Add(-8 * 24 * time.Hour).UTC()
	seedChat(t, root, stale)
	b.server.QueueTask("Asked after the restart.")
	b.start()
	b.waitForResult()

	waitForEmptyLedger(t, root)

	if _, err := os.Stat(stale.Dir); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("Stat(%s) = %v, want the stale chat's folder removed", stale.Dir, err)
	}
}

func TestSupervisorRecordsAChatSessionInTheLedger(t *testing.T) {
	b, _, root := scratchBench(t, "idle-exit")
	chat := b.server.QueueChat("Are you there?")
	b.start()
	waitFor(t, "the chat to be reported resumable", func() bool { return b.server.IsResumable(chat) })

	got := chatLedger(t, root)

	if len(got) != 1 {
		t.Fatalf("chatLedger() = %+v, want one entry", got)
	}
	want := tasks.LedgerEntry{
		TaskID:    chat,
		Dir:       filepath.Join(root, chat),
		Kind:      "chat",
		ClaimID:   "claim-" + chat,
		SessionID: "session-1",
		State:     "resumable",
		UpdatedAt: got[0].UpdatedAt,
		Seq:       got[0].Seq,
	}
	if diff := cmp.Diff([]tasks.LedgerEntry{want}, got); diff != "" {
		t.Errorf("ledger (-want +got):\n%s", diff)
	}
}

func TestSupervisorKeepsAChatResumableAcrossLivesWithFewerUpdates(t *testing.T) {
	b := newBench(t, "idle-lives")
	chat := b.server.QueueChat("Are you there?")
	b.start()
	waitFor(t, "the chat to be reported resumable", func() bool { return b.server.IsResumable(chat) })

	for range 2 {
		b.server.ResumeChat(chat)
		waitFor(t, "the chat to be reported resumable again", func() bool {
			return b.server.IsResumable(chat)
		})
	}

	var last int
	for _, update := range b.updates() {
		if update.Payload.Seq == nil || *update.Payload.Seq <= last {
			t.Errorf("update seqs = %v, want them to rise across lives", b.updates())
			break
		}
		last = *update.Payload.Seq
	}
	if got := len(b.updates()); got != 4 {
		t.Errorf("accepted %d updates, want 4 (running and resumable, then one per resumed life)", got)
	}
}

func TestSupervisorReportsASweptChatResumableAboveItsEarlierSeq(t *testing.T) {
	b, _, root := scratchBench(t, "done")
	chat := b.server.QueueChat("Held when the daemon died.")
	if _, err := b.link.Link.ClaimTask(t.Context(), chat); err != nil {
		t.Fatalf("ClaimTask(%s) failed: %v", chat, err)
	}
	for seq := 1; seq <= 3; seq++ {
		message := standards.TaskUpdateV1{
			SchemaVersion: standards.TaskUpdateV1Version,
			Kind:          "task.update",
			ID:            fmt.Sprintf("00000000-0000-4000-8000-%012d", seq),
			EmittedAt:     time.Now().UTC(),
			Payload:       standards.TaskUpdateV1Payload{TaskID: chat, ClaimID: "claim-" + chat, State: "running", Seq: &seq},
		}
		if _, err := b.link.Link.ReportTaskUpdate(t.Context(), message); err != nil {
			t.Fatalf("ReportTaskUpdate(seq %d) failed: %v", seq, err)
		}
	}
	entry := chatEntry(root, chat, "running")
	entry.Seq = 3
	seedChat(t, root, entry)
	b.start()

	waitFor(t, "the chat to be reported resumable", func() bool { return b.server.IsResumable(chat) })

	if got := chatLedger(t, root); len(got) != 1 || got[0].Seq <= 3 {
		t.Errorf("ledger = %+v, want the seq of the report recorded above 3", got)
	}
}

func TestSupervisorReleasesTheFolderOfAHeldChatItCannotResume(t *testing.T) {
	b, _, root := scratchBench(t, "done")
	stale := b.server.QueueChat("Held under another claim.")
	if _, err := b.link.Link.ClaimTask(t.Context(), stale); err != nil {
		t.Fatalf("ClaimTask(%s) failed: %v", stale, err)
	}
	kept := b.server.QueueChat("Held under its claim.")
	if _, err := b.link.Link.ClaimTask(t.Context(), kept); err != nil {
		t.Fatalf("ClaimTask(%s) failed: %v", kept, err)
	}
	other := chatEntry(root, stale, "resumable")
	other.ClaimID = "claim-older"
	seedChat(t, root, other)
	same := chatEntry(root, kept, "resumable")
	seedChat(t, root, same)
	b.start()

	waitFor(t, "the mismatched chat to be reported failed", func() bool { return len(b.server.TaskResults()) == 1 })
	waitFor(t, "the matching chat to be reported resumable", func() bool { return b.server.IsResumable(kept) })

	got := b.results()[0].Payload
	if got.TaskID != stale || got.Failure == nil || got.Failure.Code != "daemon_restarted" {
		t.Errorf("result = %q %+v, want task %s failed daemon_restarted", got.TaskID, got.Failure, stale)
	}
	if _, err := os.Stat(other.Dir); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("Stat(%s) = %v, want the folder of the failed chat removed", other.Dir, err)
	}
	if _, err := os.Stat(same.Dir); err != nil {
		t.Errorf("Stat(%s) = %v, want the matching chat's folder kept", same.Dir, err)
	}
}

func TestSupervisorLeavesAChatWaitingOnAPermissionPromptOrItsIdleTimeoutAlone(t *testing.T) {
	type ending struct {
		Resumable bool
		Outcome   standards.TaskResultV1PayloadOutcome
		Code      string
	}
	cases := []struct {
		name        string
		behaviour   string
		idleTimeout *int
		permission  int
		want        ending
	}{
		{
			name:       "a prompt that settles within the permission wait does not stop the chat",
			behaviour:  "permission-quiet",
			permission: 3,
			want:       ending{Outcome: standards.TaskResultV1PayloadOutcomeDone},
		},
		{
			name:       "a prompt never settled fails the chat once the permission wait has passed",
			behaviour:  "permission-stuck",
			permission: 1,
			want:       ending{Outcome: standards.TaskResultV1PayloadOutcomeFailed, Code: "silence_limit"},
		},
		{
			name:      "a permission prompt waits longer than the silence limit",
			behaviour: "permission-quiet",
			want:      ending{Outcome: standards.TaskResultV1PayloadOutcomeDone},
		},
		{
			name:      "silence after the permission settles fails the chat",
			behaviour: "settled-then-silent",
			want:      ending{Outcome: standards.TaskResultV1PayloadOutcomeFailed, Code: "silence_limit"},
		},
		{
			name:        "a runner waiting out an idle timeout longer than the silence limit goes resumable",
			behaviour:   "quiet-then-idle",
			idleTimeout: new(2),
			want:        ending{Resumable: true},
		},
		{
			name:      "silence longer than the limit with no idle timeout fails the chat",
			behaviour: "quiet-then-idle",
			want:      ending{Outcome: standards.TaskResultV1PayloadOutcomeFailed, Code: "silence_limit"},
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			b := newBench(t, tc.behaviour)
			busy := &tasks.Busy{}
			b.supervisor.Busy = busy
			permission := 900
			if tc.permission > 0 {
				permission = tc.permission
			}
			b.link.limits = &standards.TaskAssignedV1PayloadLimits{
				MaxRunSeconds:         1800,
				PermissionWaitSeconds: permission,
				SilenceLimitSeconds:   new(1),
				IdleTimeoutSeconds:    tc.idleTimeout,
			}
			chat := b.server.QueueChat("Are you there?")
			b.start()

			var got ending
			if tc.want.Resumable {
				waitFor(t, "the chat to be reported resumable", func() bool { return b.server.IsResumable(chat) })
				got.Resumable = true
				if results := b.server.TaskResults(); len(results) != 0 {
					t.Errorf("results = %s, want none for a chat that can resume", results)
				}
			} else {
				result := b.waitForResult().Payload
				got.Outcome = result.Outcome
				if result.Failure != nil {
					got.Code = result.Failure.Code
				}
			}

			if tc.want.Code != "" {
				waitFor(t, "the failed chat to give up its slot", func() bool { return busy.Running() == 0 })
			}
			if diff := cmp.Diff(tc.want, got); diff != "" {
				t.Errorf("how the chat ended with the %s behaviour (-want +got):\n%s", tc.behaviour, diff)
			}
		})
	}
}

func TestSupervisorFailsAChatWhosePreparationOutlastsItsSilenceLimit(t *testing.T) {
	b := newBench(t, "done")
	busy := &tasks.Busy{}
	b.supervisor.Busy = busy
	b.workspaces.prepareDelay = time.Hour
	b.link.limits = &standards.TaskAssignedV1PayloadLimits{MaxRunSeconds: 1800, PermissionWaitSeconds: 900, SilenceLimitSeconds: new(1)}
	b.server.QueueChat("Are you there?")
	b.start()

	got := b.waitForResult().Payload

	if got.Outcome != standards.TaskResultV1PayloadOutcomeFailed || got.Failure == nil || got.Failure.Code != "silence_limit" {
		t.Errorf("result = %q %+v, want failed silence_limit", got.Outcome, got.Failure)
	}
	waitFor(t, "the chat to give up its slot", func() bool { return busy.Running() == 0 })
	if started := b.runner.started(); started != 0 {
		t.Errorf("runner started %d times, want 0 for a chat that never finished preparing", started)
	}
}

func TestSupervisorKeepsTheNewClaimOfAResumedChatBeforeItsRunnerStarts(t *testing.T) {
	b, _, root := scratchBench(t, "idle-exit")
	chat := b.server.QueueChat("Are you there?")
	stop := b.start()
	waitFor(t, "the chat to be reported resumable", func() bool { return b.server.IsResumable(chat) })
	stop()
	before := chatLedger(t, root)
	if len(before) != 1 || before[0].Seq == 0 || before[0].ClaimID != "claim-"+chat {
		t.Fatalf("ledger = %+v, want one entry under claim-%s with a seq", before, chat)
	}

	blocked := &helperRunner{behaviour: "idle-exit", out: t.TempDir(), commandDelay: time.Hour}
	second := b.supervisor.Clone()
	second.Runner = blocked
	b.server.ResumeChat(chat)
	secondStop := runSupervisor(t, second)
	secondClaim := "claim-" + chat + "-2"
	waitFor(t, "the ledger to carry the new claim", func() bool {
		entries := chatLedger(t, root)
		return len(entries) == 1 && entries[0].ClaimID == secondClaim
	})
	secondStop()

	got := chatLedger(t, root)
	if len(got) != 1 {
		t.Fatalf("ledger = %+v, want one entry", got)
	}
	want := before[0]
	want.ClaimID = secondClaim
	want.UpdatedAt = got[0].UpdatedAt
	if diff := cmp.Diff([]tasks.LedgerEntry{want}, got); diff != "" {
		t.Errorf("ledger after the claim (-want +got):\n%s", diff)
	}
	if started := blocked.started(); started != 0 {
		t.Errorf("runner started %d times, want 0 before the ledger carries the claim", started)
	}

	thirdStop := runSupervisor(t, b.supervisor.Clone())
	defer thirdStop()
	waitFor(t, "the chat to be reported resumable", func() bool { return b.server.IsResumable(chat) })

	if results := b.server.TaskResults(); len(results) != 0 {
		t.Errorf("results = %s, want none for a chat that can resume", results)
	}
	updates := b.updates()
	if last := updates[len(updates)-1].Payload; last.Seq == nil || *last.Seq <= before[0].Seq {
		t.Errorf("last update seq = %v, want it above %d", last.Seq, before[0].Seq)
	}
	if _, err := os.Stat(want.Dir); err != nil {
		t.Errorf("Stat(%s) = %v, want the chat's folder kept", want.Dir, err)
	}
}

type unreadableSessions struct{ *tasks.GitWorkspaces }

func (unreadableSessions) Sessions(context.Context) ([]tasks.LedgerEntry, error) {
	return nil, errors.New("the ledger cannot be read")
}

func TestSupervisorLeavesNoHeldChatFailedWithItsFolderBehindWhenTheLedgerCannotBeRead(t *testing.T) {
	b, workspaces, root := scratchBench(t, "done")
	b.supervisor.Workspaces = unreadableSessions{workspaces}
	chat := b.server.QueueChat("Held when the daemon died.")
	if _, err := b.link.Link.ClaimTask(t.Context(), chat); err != nil {
		t.Fatalf("ClaimTask(%s) failed: %v", chat, err)
	}
	entry := chatEntry(root, chat, "running")
	seedChat(t, root, entry)
	b.start()

	got := b.waitForResult().Payload

	if got.TaskID != chat || got.Failure == nil || got.Failure.Code != "daemon_restarted" {
		t.Errorf("result = %q %+v, want task %s failed daemon_restarted", got.TaskID, got.Failure, chat)
	}
	waitFor(t, "the folder of the failed chat to be removed", func() bool {
		_, err := os.Stat(entry.Dir)
		return errors.Is(err, os.ErrNotExist)
	})
	waitForEmptyLedger(t, root)
}

func holdResumableChat(t *testing.T, b *bench, chat string, seqs int) {
	t.Helper()

	if _, err := b.link.Link.ClaimTask(t.Context(), chat); err != nil {
		t.Fatalf("ClaimTask(%s) failed: %v", chat, err)
	}
	for seq := 1; seq <= seqs; seq++ {
		payload := standards.TaskUpdateV1Payload{TaskID: chat, ClaimID: "claim-" + chat, State: "running", Seq: &seq}
		if seq == seqs {
			payload.State = "resumable"
			payload.SessionID = new("session-1")
		}
		message := standards.TaskUpdateV1{
			SchemaVersion: standards.TaskUpdateV1Version,
			Kind:          "task.update",
			ID:            fmt.Sprintf("00000000-0000-4000-8000-%012d", seq),
			EmittedAt:     time.Now().UTC(),
			Payload:       payload,
		}
		if _, err := b.link.Link.ReportTaskUpdate(t.Context(), message); err != nil {
			t.Fatalf("ReportTaskUpdate(seq %d) failed: %v", seq, err)
		}
	}
	if !b.server.IsResumable(chat) {
		t.Fatalf("IsResumable(%s) = false, want the chat resumable at Dash after its updates", chat)
	}
}

func TestSupervisorFailsAResumedChatTheLedgerDoesNotKnow(t *testing.T) {
	b, _, root := scratchBench(t, "idle-exit")
	chat := b.server.QueueChat("Are you there?")
	holdResumableChat(t, b, chat, 3)
	b.server.ResumeChat(chat)
	b.start()

	got := b.waitForResult().Payload

	if got.TaskID != chat || got.Outcome != standards.TaskResultV1PayloadOutcomeFailed || got.Failure == nil || got.Failure.Code != "chat_state_lost" {
		t.Errorf("result = %q %q %+v, want task %s failed chat_state_lost", got.TaskID, got.Outcome, got.Failure, chat)
	}
	if started := b.runner.started(); started != 0 {
		t.Errorf("runner started %d times, want 0 for a chat whose state is lost", started)
	}
	if diff := cmp.Diff([]tasks.LedgerEntry(nil), chatLedger(t, root)); diff != "" {
		t.Errorf("ledger (-want +got):\n%s", diff)
	}
}

func TestSupervisorContinuesTheUpdateSeqOfAResumedChatFromTheLedger(t *testing.T) {
	b, _, root := scratchBench(t, "idle-exit")
	chat := b.server.QueueChat("Are you there?")
	holdResumableChat(t, b, chat, 3)
	entry := chatEntry(root, chat, "resumable")
	entry.Seq = 3
	seedChat(t, root, entry)
	b.server.ResumeChat(chat)
	b.start()

	waitFor(t, "the resumed chat to be reported resumable again", func() bool {
		return len(b.updates()) == 5 && b.server.IsResumable(chat)
	})

	var got []int
	for _, update := range b.updates() {
		got = append(got, *update.Payload.Seq)
	}
	if diff := cmp.Diff([]int{1, 2, 3, 4, 5}, got); diff != "" {
		t.Errorf("accepted update seqs (-want +got), the resumed chat continuing from the ledger's seq 3:\n%s", diff)
	}
}

// runSupervisor runs a Supervisor until the test ends or the function it
// answers is called, and waits for it to return.
func runSupervisor(t *testing.T, supervisor *tasks.Supervisor) (stop func()) {
	t.Helper()

	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() {
		defer close(done)
		supervisor.Run(ctx)
	}()
	stop = func() {
		cancel()
		<-done
	}
	t.Cleanup(stop)
	return stop
}

func TestSupervisorPrunesResumableChatsPastTheResumeWindowWhileItRuns(t *testing.T) {
	b, _, root := scratchBench(t, "done")
	start := time.Now().UTC()
	var clock atomic.Int64
	clock.Store(start.UnixNano())
	b.supervisor.Clock = func() time.Time { return time.Unix(0, clock.Load()).UTC() }
	b.server.HideOpenChats(true)
	expired := chatEntry(root, "task-expired", "resumable")
	expired.UpdatedAt = start.Add(-6 * 24 * time.Hour)
	younger := chatEntry(root, "task-younger", "resumable")
	younger.UpdatedAt = start.Add(-24 * time.Hour)
	seedChat(t, root, expired)
	seedChat(t, root, younger)
	b.start()
	waitFor(t, "the startup sweep to be over", func() bool { return b.link.fetched() >= 2 })
	if diff := cmp.Diff([]tasks.LedgerEntry{expired, younger}, chatLedger(t, root)); diff != "" {
		t.Fatalf("ledger after the sweep (-want +got):\n%s", diff)
	}

	clock.Add(int64(2 * 24 * time.Hour))

	waitFor(t, "the expired chat to be pruned", func() bool { return len(chatLedger(t, root)) == 1 })
	if diff := cmp.Diff([]tasks.LedgerEntry{younger}, chatLedger(t, root)); diff != "" {
		t.Errorf("ledger after the prune (-want +got):\n%s", diff)
	}
	if _, err := os.Stat(expired.Dir); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("Stat(%s) = %v, want the expired chat's folder removed", expired.Dir, err)
	}
	if _, err := os.Stat(younger.Dir); err != nil {
		t.Errorf("Stat(%s) = %v, want the younger chat's folder kept", younger.Dir, err)
	}
}
