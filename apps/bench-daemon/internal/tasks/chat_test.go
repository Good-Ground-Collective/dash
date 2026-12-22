package tasks_test

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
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
	var start struct {
		Kind            string
		ResumeSessionID string
		IdleTimeoutMs   int
	}
	if err := json.Unmarshal([]byte(b.file("start-"+chat+".json")), &start); err != nil {
		t.Fatalf("decode the start line: %v", err)
	}
	if want := (struct {
		Kind            string
		ResumeSessionID string
		IdleTimeoutMs   int
	}{"chat", "session-1", 300000}); start != want {
		t.Errorf("start line = %+v, want %+v", start, want)
	}
	if got.CostUsd == nil || *got.CostUsd != 0.75 || got.NumTurns == nil || *got.NumTurns != 5 {
		t.Errorf("result cost %v turns %v, want 0.75 and 5 summed over both runner lives", got.CostUsd, got.NumTurns)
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
		t.Fatal(err)
	}
	if err := (&tasks.Ledger{Path: filepath.Join(root, "ledger.json")}).Add(entry); err != nil {
		t.Fatal(err)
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
	kept := chatEntry(root, "task-kept", "resumable")
	seedChat(t, root, kept)
	b.server.QueueTask("Asked after the restart.")
	b.start()
	b.waitForResult()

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
	if len(got) != 1 || got[0].State != "resumable" || got[0].Runner != nil {
		t.Errorf("ledger = %+v, want the chat kept resumable with no runner", got)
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
		t.Fatalf("ledger = %+v, want one entry", got)
	}
	entry := got[0]
	if entry.TaskID != chat || entry.ClaimID != "claim-"+chat || entry.SessionID != "session-1" || entry.State != "resumable" ||
		entry.Kind != "chat" || entry.Dir != filepath.Join(root, chat) {
		t.Errorf("ledger entry = %+v, want %s under claim-%s, session-1, resumable in %s", entry, chat, chat, filepath.Join(root, chat))
	}
}

func TestLedgerSetSessionKeepsWhatTheCallLeavesOutAndDropsTheRunnerOnceResumable(t *testing.T) {
	ledger := &tasks.Ledger{Path: filepath.Join(t.TempDir(), "ledger.json")}
	runner := tasks.RunnerProcess{PID: 4, Group: 4, Started: "x"}
	if err := ledger.Add(tasks.LedgerEntry{TaskID: "task-1", Dir: "/state/task-1", Kind: "chat", ClaimID: "claim-1", Runner: &runner}); err != nil {
		t.Fatal(err)
	}

	for _, session := range []tasks.Session{
		{SessionID: "session-1", State: "running"},
		{State: "resumable", CostUSD: 0.25, Turns: 2},
		{CostUSD: 0.75, Turns: 5},
	} {
		if err := ledger.SetSession("task-1", session); err != nil {
			t.Fatalf("SetSession(%+v) failed: %v", session, err)
		}
	}
	got, err := (&tasks.Ledger{Path: ledger.Path}).Entries()
	if err != nil {
		t.Fatalf("Entries() failed: %v", err)
	}

	want := []tasks.LedgerEntry{{TaskID: "task-1", Dir: "/state/task-1", Kind: "chat", ClaimID: "claim-1", SessionID: "session-1", State: "resumable", CostUSD: 0.75, Turns: 5}}
	if diff := cmp.Diff(want, got); diff != "" {
		t.Errorf("Entries() (-want +got):\n%s", diff)
	}
	if err := ledger.SetSession("task-unknown", tasks.Session{State: "running"}); err != nil {
		t.Errorf("SetSession(task-unknown) = %v, want no error", err)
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
