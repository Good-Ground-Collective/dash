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

func TestServerHoldsABenchToTwoClaimedTasksAndFencesTheClaimId(t *testing.T) {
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

func TestServerGivesEachAssignmentItsOwnEnvelopeId(t *testing.T) {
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
