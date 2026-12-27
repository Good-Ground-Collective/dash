package dashtest_test

import (
	"errors"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dashtest"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

func newTaskServer(t *testing.T) (*dashtest.Server, *dash.Client) {
	t.Helper()

	server := dashtest.New(t, dashtest.Options{APIKey: benchKey, BenchID: "bench-7"})
	client, err := dash.New(server.URL, nil)
	if err != nil {
		t.Fatal(err)
	}
	return server, client
}

func TestServerHoldsABenchToTwoClaimedTasksAndFencesTheClaimID(t *testing.T) {
	server, client := newTaskServer(t)
	first, second, third := server.QueueTask("one?"), server.QueueTask("two?"), server.QueueTask("three?")

	offers, err := client.FetchTasks(t.Context(), "bench-7", benchKey)
	if err != nil {
		t.Fatalf("FetchTasks() failed: %v", err)
	}
	var offered []string
	for _, offer := range offers.Offers {
		offered = append(offered, offer.TaskID)
	}
	if diff := cmp.Diff([]string{first, second}, offered); diff != "" {
		t.Fatalf("FetchTasks() offered task ids (-want +got):\n%s", diff)
	}

	claimed := map[string]string{}
	for _, id := range []string{first, second} {
		assigned, err := client.ClaimTask(t.Context(), "bench-7", benchKey, id)
		if err != nil {
			t.Fatalf("ClaimTask(%s) failed: %v", id, err)
		}
		claimed[id] = assigned.Payload.ClaimID
	}
	if _, err := client.ClaimTask(t.Context(), "bench-7", benchKey, third); !errors.Is(err, dash.ErrTaskNotClaimable) {
		t.Errorf("third ClaimTask() = %v, want ErrTaskNotClaimable", err)
	}
	if _, err := client.ClaimTask(t.Context(), "bench-7", benchKey, first); !errors.Is(err, dash.ErrTaskNotClaimable) {
		t.Errorf("claiming a held task again = %v, want ErrTaskNotClaimable", err)
	}

	held, err := client.FetchTasks(t.Context(), "bench-7", benchKey)
	if err != nil {
		t.Fatalf("FetchTasks() failed: %v", err)
	}
	if len(held.Offers) != 0 || len(held.Held) != 2 {
		t.Errorf("FetchTasks() with a full bench = %+v, want no offers and two held", held)
	}

	if _, err := client.RenewTaskLease(t.Context(), "bench-7", benchKey, first, "claim-stale"); !errors.Is(err, dash.ErrTaskLeaseLost) {
		t.Errorf("RenewTaskLease() with a stale claim id = %v, want ErrTaskLeaseLost", err)
	}

	server.RequestTaskCancel(first)
	lease, err := client.RenewTaskLease(t.Context(), "bench-7", benchKey, first, claimed[first])
	if err != nil || !lease.CancelRequested {
		t.Errorf("RenewTaskLease() after a cancel = %+v, %v, want the cancel requested", lease, err)
	}

	server.ExpireTaskLease(second)
	if _, err := client.RenewTaskLease(t.Context(), "bench-7", benchKey, second, claimed[second]); !errors.Is(err, dash.ErrTaskLeaseLost) {
		t.Errorf("RenewTaskLease() after the lease expired = %v, want ErrTaskLeaseLost", err)
	}
	if _, err := client.ClaimTask(t.Context(), "bench-7", benchKey, third); err != nil {
		t.Errorf("ClaimTask() with a slot freed by the lost lease failed: %v", err)
	}
}

func TestServerKeepsUpdatesAndTakesAResultOnce(t *testing.T) {
	server, client := newTaskServer(t)
	id := server.QueueTask("why?")
	assigned, err := client.ClaimTask(t.Context(), "bench-7", benchKey, id)
	if err != nil {
		t.Fatalf("ClaimTask() failed: %v", err)
	}
	claimID := assigned.Payload.ClaimID

	update := standards.TaskUpdateV1{
		ID: "6f1c2a4e-8b3d-4c5e-9f70-1a2b3c4d5e6f", Kind: "task.update", SchemaVersion: "1.0", EmittedAt: time.Now().UTC(),
		Payload: standards.TaskUpdateV1Payload{TaskID: id, ClaimID: claimID, State: "running"},
	}
	if _, err := client.ReportTaskUpdate(t.Context(), "bench-7", benchKey, update); err != nil {
		t.Fatalf("ReportTaskUpdate() failed: %v", err)
	}
	update.Payload.ClaimID = "claim-stale"
	if _, err := client.ReportTaskUpdate(t.Context(), "bench-7", benchKey, update); !errors.Is(err, dash.ErrTaskLeaseLost) {
		t.Errorf("ReportTaskUpdate() with a stale claim id = %v, want ErrTaskLeaseLost", err)
	}
	if got := len(server.TaskUpdates()); got != 1 {
		t.Errorf("TaskUpdates() holds %d messages, want 1", got)
	}

	result := standards.TaskResultV1{
		ID: "6f1c2a4e-8b3d-4c5e-9f70-1a2b3c4d5e6f", Kind: "task.result", SchemaVersion: "1.0", EmittedAt: time.Now().UTC(),
		Payload: standards.TaskResultV1Payload{
			TaskID: id, ClaimID: "claim-stale", Outcome: standards.TaskResultV1PayloadOutcomeDone,
			StartedAt: time.Now().UTC(), EndedAt: time.Now().UTC(),
		},
	}
	if err := client.ReportTaskResult(t.Context(), "bench-7", benchKey, result); !errors.Is(err, dash.ErrTaskLeaseLost) {
		t.Errorf("ReportTaskResult() with a stale claim id = %v, want ErrTaskLeaseLost", err)
	}
	result.Payload.ClaimID = claimID
	for range 2 {
		if err := client.ReportTaskResult(t.Context(), "bench-7", benchKey, result); err != nil {
			t.Fatalf("ReportTaskResult() failed: %v", err)
		}
	}
	if got := len(server.TaskResults()); got != 1 {
		t.Errorf("TaskResults() holds %d messages after a repeat, want 1", got)
	}
}

func TestServerCancelsAQueuedTaskAndRefusesABenchWithoutThePermission(t *testing.T) {
	server, client := newTaskServer(t)
	id := server.QueueTask("why?")

	server.RequestTaskCancel(id)
	if _, err := client.ClaimTask(t.Context(), "bench-7", benchKey, id); !errors.Is(err, dash.ErrTaskNotClaimable) {
		t.Errorf("ClaimTask() of a cancelled task = %v, want ErrTaskNotClaimable", err)
	}

	server.RefuseTasks(true)
	if _, err := client.FetchTasks(t.Context(), "bench-7", benchKey); !errors.Is(err, dash.ErrTasksNotPermitted) {
		t.Errorf("FetchTasks() while refused = %v, want ErrTasksNotPermitted", err)
	}
}

func TestServerRoundTripsAQuestionWithControlCharacters(t *testing.T) {
	server, client := newTaskServer(t)
	question := "why\x00 is \x1b[31mred\x1b[0m?\n\"quoted\" \\"
	id := server.QueueTask(question)

	assigned, err := client.ClaimTask(t.Context(), "bench-7", benchKey, id)
	if err != nil {
		t.Fatalf("ClaimTask() of a question with control characters failed: %v", err)
	}

	if assigned.Payload.Question != question {
		t.Errorf("ClaimTask() question = %q, want %q", assigned.Payload.Question, question)
	}
}

func TestServerGivesEachAssignmentItsOwnEnvelopeID(t *testing.T) {
	server, client := newTaskServer(t)
	first, second := server.QueueTask("one?"), server.QueueTask("two?")

	ids := map[string]bool{}
	for _, id := range []string{first, second} {
		assigned, err := client.ClaimTask(t.Context(), "bench-7", benchKey, id)
		if err != nil {
			t.Fatalf("ClaimTask(%s) failed: %v", id, err)
		}
		ids[assigned.ID] = true
	}

	if len(ids) != 2 {
		t.Errorf("two assignments carried the envelope ids %v, want two different ids", ids)
	}
}

func TestServerServesAPersonalTaskItsCredentials(t *testing.T) {
	server, client := newTaskServer(t)
	credentials := dash.RunCredentials{
		Restricted: true,
		Claude:     dash.ClaudeCredential{TokenID: "claude-1", Token: "claude-test-value"},
		GitHub:     &dash.GitHubCredential{Token: "github-test-value", Login: "octocat", ExpiresAt: time.Date(2030, 1, 1, 1, 0, 0, 0, time.UTC)},
	}
	id := server.QueuePersonalTask("why?", "research", credentials)

	assigned, err := client.ClaimTask(t.Context(), "bench-7", benchKey, id)
	if err != nil {
		t.Fatalf("ClaimTask() failed: %v", err)
	}
	got, err := client.RunCredentials(t.Context(), "bench-7", benchKey, id, assigned.Payload.ClaimID)
	if err != nil {
		t.Fatalf("RunCredentials() failed: %v", err)
	}

	if diff := cmp.Diff(new(dash.WorkPersonal), assigned.Payload.Work); diff != "" {
		t.Errorf("ClaimTask() work (-want +got):\n%s", diff)
	}
	credentials.Work = dash.WorkPersonal
	if diff := cmp.Diff(credentials, got); diff != "" {
		t.Errorf("RunCredentials() (-want +got):\n%s", diff)
	}
}

func TestServerSaysAnAgentTaskIsAgentWork(t *testing.T) {
	server, client := newTaskServer(t)
	id := server.QueueAgentTask("why?", "research", "00000000-0000-4000-8000-0000000000a1", dash.RunCredentials{
		Name:   "Scout",
		Claude: dash.ClaudeCredential{TokenID: "claude-1", Token: "claude-test-value"},
	})

	assigned, err := client.ClaimTask(t.Context(), "bench-7", benchKey, id)
	if err != nil {
		t.Fatalf("ClaimTask() failed: %v", err)
	}
	got, err := client.RunCredentials(t.Context(), "bench-7", benchKey, id, assigned.Payload.ClaimID)
	if err != nil {
		t.Fatalf("RunCredentials() failed: %v", err)
	}

	if diff := cmp.Diff(new(dash.WorkAgent), assigned.Payload.Work); diff != "" {
		t.Errorf("ClaimTask() work (-want +got):\n%s", diff)
	}
	if got.Work != dash.WorkAgent {
		t.Errorf("RunCredentials() work = %q, want %q", got.Work, dash.WorkAgent)
	}
}

func TestServerServesATaskWithNoWorkOnceItHasCredentials(t *testing.T) {
	server, client := newTaskServer(t)
	id := server.QueueTask("why?")
	assigned, err := client.ClaimTask(t.Context(), "bench-7", benchKey, id)
	if err != nil {
		t.Fatalf("ClaimTask() failed: %v", err)
	}

	if _, err := client.RunCredentials(t.Context(), "bench-7", benchKey, id, assigned.Payload.ClaimID); err == nil {
		t.Error("RunCredentials() before any credentials succeeded, want the 404")
	}
	server.RotateRunCredentials(id, dash.RunCredentials{
		Name:   "Scout",
		Claude: dash.ClaudeCredential{TokenID: "claude-1", Token: "claude-test-value"},
	})
	got, err := client.RunCredentials(t.Context(), "bench-7", benchKey, id, assigned.Payload.ClaimID)
	if err != nil {
		t.Fatalf("RunCredentials() failed: %v", err)
	}

	if assigned.Payload.Work != nil || got.Work != "" {
		t.Errorf("work = %v in the assignment and %q in the answer, want neither", assigned.Payload.Work, got.Work)
	}
}

// claimTask claims the queued task and answers its claim id.
func claimTask(t *testing.T, client *dash.Client, taskID string) string {
	t.Helper()

	assigned, err := client.ClaimTask(t.Context(), "bench-7", benchKey, taskID)
	if err != nil {
		t.Fatalf("ClaimTask(%s) failed: %v", taskID, err)
	}
	return assigned.Payload.ClaimID
}

func TestServerRevokesATasksCredentials(t *testing.T) {
	server, client := newTaskServer(t)
	id := server.QueueAgentTask("why?", "research", "00000000-0000-4000-8000-0000000000a1", dash.RunCredentials{
		Name:   "Scout",
		Claude: dash.ClaudeCredential{TokenID: "claude-1", Token: "claude-test-value"},
	})
	claim := claimTask(t, client, id)
	before, err := client.RenewTaskLease(t.Context(), "bench-7", benchKey, id, claim)
	if err != nil || before.CredentialsRevoked {
		t.Fatalf("RenewTaskLease() before = %+v, %v; want the credentials standing", before, err)
	}

	server.RevokeTaskCredentials(id)

	after, err := client.RenewTaskLease(t.Context(), "bench-7", benchKey, id, claim)
	if err != nil || !after.CredentialsRevoked || !after.LeaseExpiresAt.Equal(before.LeaseExpiresAt) {
		t.Errorf("RenewTaskLease() after = %+v, %v; want revoked, with the lease still ending %v", after, err, before.LeaseExpiresAt)
	}
	if _, err := client.RunCredentials(t.Context(), "bench-7", benchKey, id, claim); !errors.Is(err, dash.ErrCredentialsRevoked) {
		t.Errorf("RunCredentials() = %v, want ErrCredentialsRevoked", err)
	}
}

func TestServerResumesAChatWhoseCredentialsWereRevoked(t *testing.T) {
	const session = "session-1"
	revoked := &standards.TaskResultV1PayloadFailure{Code: "credentials_revoked", Message: "revoked"}
	result := func(outcome standards.TaskResultV1PayloadOutcome, failed *standards.TaskResultV1PayloadFailure) func(*testing.T, *dashtest.Server, *dash.Client, string, string) {
		return func(t *testing.T, _ *dashtest.Server, client *dash.Client, id, claim string) {
			t.Helper()
			message := standards.TaskResultV1{
				SchemaVersion: standards.TaskResultV1Version,
				Kind:          "task.result",
				ID:            "00000000-0000-4000-8000-000000000001",
				EmittedAt:     time.Now().UTC(),
				Payload: standards.TaskResultV1Payload{
					TaskID: id, ClaimID: claim, Outcome: outcome, Failure: failed, SessionID: new(session),
					StartedAt: time.Now().UTC(), EndedAt: time.Now().UTC(),
				},
			}
			if err := client.ReportTaskResult(t.Context(), "bench-7", benchKey, message); err != nil {
				t.Fatalf("ReportTaskResult() failed: %v", err)
			}
		}
	}
	update := func(t *testing.T, _ *dashtest.Server, client *dash.Client, id, claim string) {
		t.Helper()
		lease, err := client.ReportTaskUpdate(t.Context(), "bench-7", benchKey, standards.TaskUpdateV1{
			SchemaVersion: standards.TaskUpdateV1Version,
			Kind:          "task.update",
			ID:            "00000000-0000-4000-8000-000000000002",
			EmittedAt:     time.Now().UTC(),
			Payload: standards.TaskUpdateV1Payload{
				TaskID: id, ClaimID: claim, State: "resumable", SessionID: new(session), Seq: new(1),
			},
		})
		if err != nil || !lease.CredentialsRevoked {
			t.Fatalf("ReportTaskUpdate() = %+v, %v; want it accepted and revoked", lease, err)
		}
	}
	lapse := func(_ *testing.T, server *dashtest.Server, _ *dash.Client, id, _ string) { server.ExpireTaskLease(id) }
	failed := func(code string) *standards.TaskResultV1PayloadFailure {
		return &standards.TaskResultV1PayloadFailure{Code: code, Message: "could not go on"}
	}
	chat := func(server *dashtest.Server) string { return server.QueueChat("hello?") }
	mission := func(server *dashtest.Server) string {
		return server.QueueMission("run", standards.TaskAssignedV1PayloadMission{
			Scope: standards.TaskAssignedV1PayloadMissionScopeEpic, ID: "1", TicketsInFlight: 1,
		})
	}

	cases := []struct {
		name      string
		queue     func(*dashtest.Server) string
		cancel    bool
		stop      bool
		end       func(*testing.T, *dashtest.Server, *dash.Client, string, string)
		resumable bool
		queued    bool
		// named says the way the claim ended named the session.
		named bool
	}{
		{name: "a chat reported revoked", queue: chat, end: result(standards.TaskResultV1PayloadOutcomeFailed, revoked), resumable: true, named: true},
		{name: "a chat reported resumable", queue: chat, end: update, resumable: true, named: true},
		{name: "a chat whose lease lapsed", queue: chat, end: lapse, resumable: true},
		{name: "a mission reported revoked", queue: mission, end: result(standards.TaskResultV1PayloadOutcomeFailed, revoked), queued: true, named: true},
		{name: "a mission whose lease lapsed", queue: mission, end: lapse, queued: true},
		{name: "a chat refused the run's credentials", queue: chat, end: result(standards.TaskResultV1PayloadOutcomeFailed, failed("credentials_unavailable")), resumable: true, named: true},
		{name: "a chat whose Claude token was refused", queue: chat, end: result(standards.TaskResultV1PayloadOutcomeFailed, failed("claude_auth_failed")), resumable: true, named: true},
		{name: "a chat reported cancelled with no cancel asked", queue: chat, end: result(standards.TaskResultV1PayloadOutcomeCancelled, nil), resumable: true, named: true},
		{name: "a chat that failed for another reason", queue: chat, end: result(standards.TaskResultV1PayloadOutcomeFailed, failed("runner_error"))},
		{name: "a mission the owner stopped", queue: mission, stop: true, end: result(standards.TaskResultV1PayloadOutcomeCancelled, nil)},
		{name: "a chat the owner cancelled", queue: chat, cancel: true, end: result(standards.TaskResultV1PayloadOutcomeFailed, revoked)},
		{name: "a chat that had finished", queue: chat, end: result(standards.TaskResultV1PayloadOutcomeDone, nil)},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			server, client := newTaskServer(t)
			server.SetCapacity(4)
			id := tc.queue(server)
			claim := claimTask(t, client, id)
			server.RevokeTaskCredentials(id)
			if tc.cancel {
				server.RequestTaskCancel(id)
			}
			if tc.stop {
				server.ControlChat(id, dash.ControlStop)
			}

			tc.end(t, server, client, id, claim)

			if got := server.IsResumable(id); got != tc.resumable {
				t.Errorf("IsResumable() = %v, want %v", got, tc.resumable)
			}
			offers, err := client.FetchTasks(t.Context(), "bench-7", benchKey)
			if err != nil {
				t.Fatalf("FetchTasks() failed: %v", err)
			}
			if got := len(offers.Offers) == 1; got != tc.queued {
				t.Errorf("offers = %+v, want the task queued: %v", offers.Offers, tc.queued)
			}
			if _, err := client.RenewTaskLease(t.Context(), "bench-7", benchKey, id, claim); !errors.Is(err, dash.ErrTaskLeaseLost) {
				t.Errorf("RenewTaskLease() with the old claim = %v, want ErrTaskLeaseLost", err)
			}
			if tc.queued || tc.resumable {
				server.ResumeChat(id)
				assigned, err := client.ClaimTask(t.Context(), "bench-7", benchKey, id)
				if err != nil {
					t.Fatalf("ClaimTask() of the resumed task failed: %v", err)
				}
				if tc.named {
					if diff := cmp.Diff(new(session), assigned.Payload.ResumeSessionID); diff != "" {
						t.Errorf("session to resume (-want +got):\n%s", diff)
					}
				}
			}
		})
	}
}
