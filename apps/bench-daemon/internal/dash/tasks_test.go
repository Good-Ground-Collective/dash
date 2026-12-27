package dash_test

import (
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const taskEnvelopeID = "6f1c2a4e-8b3d-4c5e-9f70-1a2b3c4d5e6f"

type taskRequest struct {
	method, path, escapedPath, auth, body string
}

func tasksServer(t *testing.T, status int, body string) (*dash.Client, *taskRequest) {
	t.Helper()

	seen := &taskRequest{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		sent, _ := io.ReadAll(r.Body)
		*seen = taskRequest{method: r.Method, path: r.URL.Path, escapedPath: r.URL.EscapedPath(), auth: r.Header.Get("Authorization"), body: string(sent)}
		w.WriteHeader(status)
		_, _ = w.Write([]byte(body))
	}))
	t.Cleanup(server.Close)

	client, err := dash.New(server.URL, nil)
	if err != nil {
		t.Fatal(err)
	}
	return client, seen
}

func assignedMessage(kind, claimID string) string {
	return assignedMessageFor("task-1", kind, claimID)
}

func assignedMessageFor(taskID, kind, claimID string) string {
	return `{"schemaVersion":"1.0","kind":"` + kind + `","id":"` + taskEnvelopeID + `","emittedAt":"2026-12-01T09:00:00Z","payload":{` +
		`"taskId":"` + taskID + `","claimId":"` + claimID + `","threadId":"thread-1","ownerId":"owner-1","kind":"research","question":"Why?","earlier":[],"links":{},` +
		`"leaseExpiresAt":"2026-12-01T09:02:00Z","limits":{"maxRunSeconds":1800,"permissionWaitSeconds":900},"queuedAt":"2026-12-01T08:59:00Z"}}`
}

func TestFetchTasksReadsOffersAndHeldTasks(t *testing.T) {
	client, seen := tasksServer(t, http.StatusOK,
		`{"offers":[{"taskId":"t1","queuedAt":"2026-12-01T09:00:00Z"}],"held":[{"taskId":"t2","claimId":"c2"}]}`)

	got, err := client.FetchTasks(t.Context(), "bench-7", "key")
	if err != nil {
		t.Fatalf("FetchTasks() failed: %v", err)
	}

	want := dash.TaskOffers{
		Offers: []dash.TaskOffer{{TaskID: "t1", QueuedAt: time.Date(2026, 12, 1, 9, 0, 0, 0, time.UTC)}},
		Held:   []dash.HeldTask{{TaskID: "t2", ClaimID: "c2"}},
	}
	if diff := cmp.Diff(want, got); diff != "" {
		t.Errorf("FetchTasks() (-want +got):\n%s", diff)
	}
	if want := (taskRequest{method: "GET", path: "/api/benches/bench-7/tasks", escapedPath: "/api/benches/bench-7/tasks", auth: "Bearer key"}); *seen != want {
		t.Errorf("FetchTasks() sent %+v, want %+v", *seen, want)
	}
}

func TestClaimTaskReturnsTheAssignment(t *testing.T) {
	client, seen := tasksServer(t, http.StatusOK, assignedMessage("task.assigned", "claim-9"))

	got, err := client.ClaimTask(t.Context(), "bench-7", "key", "task-1")
	if err != nil {
		t.Fatalf("ClaimTask() failed: %v", err)
	}

	if got.Payload.ClaimID != "claim-9" || got.Payload.TaskID != "task-1" || got.Payload.Question != "Why?" {
		t.Errorf("ClaimTask() = %+v, want task-1 claimed as claim-9", got.Payload)
	}
	if seen.method != "POST" || seen.path != "/api/benches/bench-7/tasks/task-1/claim" || seen.auth != "Bearer key" {
		t.Errorf("ClaimTask() sent %+v, want POST to the claim route with the bench key", *seen)
	}
}

func TestClaimTaskRefusesWhatIsNotAValidAssignment(t *testing.T) {
	tests := map[string]string{
		"wrong kind":       assignedMessage("task.update", "claim-9"),
		"missing claim id": strings.Replace(assignedMessage("task.assigned", "claim-9"), `"claimId":"claim-9",`, "", 1),
		"empty claim id":   assignedMessage("task.assigned", ""),
		"different task":   assignedMessageFor("task-2", "task.assigned", "claim-9"),
		"not a message":    `{"claimId":"claim-9"}`,
		"not json":         `claimed`,
	}
	for name, body := range tests {
		t.Run(name, func(t *testing.T) {
			client, _ := tasksServer(t, http.StatusOK, body)

			if _, err := client.ClaimTask(t.Context(), "bench-7", "key", "task-1"); err == nil {
				t.Errorf("ClaimTask() accepted %s", body)
			}
		})
	}
}

func TestRenewTaskLeaseSendsTheClaimIDAndReadsTheLease(t *testing.T) {
	client, seen := tasksServer(t, http.StatusOK, `{"leaseExpiresAt":"2026-12-01T09:02:00Z","cancelRequested":true}`)

	got, err := client.RenewTaskLease(t.Context(), "bench-7", "key", "task-1", "claim-9")
	if err != nil {
		t.Fatalf("RenewTaskLease() failed: %v", err)
	}

	want := dash.TaskLease{LeaseExpiresAt: time.Date(2026, 12, 1, 9, 2, 0, 0, time.UTC), CancelRequested: true}
	if diff := cmp.Diff(want, got); diff != "" {
		t.Errorf("RenewTaskLease() (-want +got):\n%s", diff)
	}
	if seen.path != "/api/benches/bench-7/tasks/task-1/lease" || seen.body != `{"claimId":"claim-9"}` {
		t.Errorf("RenewTaskLease() sent %+v, want the claim id to the lease route", *seen)
	}
}

func TestReportTaskUpdateSendsTheMessageAndReadsTheLease(t *testing.T) {
	client, seen := tasksServer(t, http.StatusOK, `{"leaseExpiresAt":"2026-12-01T09:02:00Z","cancelRequested":false}`)

	got, err := client.ReportTaskUpdate(t.Context(), "bench-7", "key", standards.TaskUpdateV1{
		ID: taskEnvelopeID, Kind: "task.update", SchemaVersion: "1.0",
		EmittedAt: time.Date(2026, 12, 1, 9, 1, 0, 0, time.UTC),
		Payload:   standards.TaskUpdateV1Payload{TaskID: "task-1", ClaimID: "claim-9", State: "running"},
	})
	if err != nil {
		t.Fatalf("ReportTaskUpdate() failed: %v", err)
	}

	if got.CancelRequested || got.LeaseExpiresAt.IsZero() {
		t.Errorf("ReportTaskUpdate() = %+v, want a lease with no cancel", got)
	}
	want := `{"emittedAt":"2026-12-01T09:01:00Z","id":"` + taskEnvelopeID + `","kind":"task.update","payload":{"claimId":"claim-9","state":"running","taskId":"task-1"},"schemaVersion":"1.0"}`
	if seen.path != "/api/benches/bench-7/tasks/task-1/updates" {
		t.Errorf("ReportTaskUpdate() posted to %q, want the updates route", seen.path)
	}
	if diff := cmp.Diff(want, seen.body); diff != "" {
		t.Errorf("ReportTaskUpdate() body (-want +got):\n%s", diff)
	}
}

func TestReportTaskResultSendsTheMessage(t *testing.T) {
	client, seen := tasksServer(t, http.StatusNoContent, "")

	err := client.ReportTaskResult(t.Context(), "bench-7", "key", standards.TaskResultV1{
		ID: taskEnvelopeID, Kind: "task.result", SchemaVersion: "1.0",
		EmittedAt: time.Date(2026, 12, 1, 9, 5, 0, 0, time.UTC),
		Payload: standards.TaskResultV1Payload{
			TaskID: "task-1", ClaimID: "claim-9", Outcome: standards.TaskResultV1PayloadOutcomeDone,
			StartedAt: time.Date(2026, 12, 1, 9, 0, 0, 0, time.UTC), EndedAt: time.Date(2026, 12, 1, 9, 5, 0, 0, time.UTC),
		},
	})
	if err != nil {
		t.Fatalf("ReportTaskResult() failed: %v", err)
	}

	want := `{"emittedAt":"2026-12-01T09:05:00Z","id":"` + taskEnvelopeID + `","kind":"task.result","payload":{"claimId":"claim-9","endedAt":"2026-12-01T09:05:00Z","outcome":"done","startedAt":"2026-12-01T09:00:00Z","taskId":"task-1"},"schemaVersion":"1.0"}`
	if seen.path != "/api/benches/bench-7/tasks/task-1/result" {
		t.Errorf("ReportTaskResult() posted to %q, want the result route", seen.path)
	}
	if diff := cmp.Diff(want, seen.body); diff != "" {
		t.Errorf("ReportTaskResult() body (-want +got):\n%s", diff)
	}
}

func TestTaskCallsTurnDashsRefusalsIntoErrors(t *testing.T) {
	update := standards.TaskUpdateV1{Payload: standards.TaskUpdateV1Payload{TaskID: "task-1", ClaimID: "claim-9", State: "running"}}
	result := standards.TaskResultV1{Payload: standards.TaskResultV1Payload{TaskID: "task-1", ClaimID: "claim-9"}}
	calls := map[string]func(*dash.Client) error{
		"FetchTasks": func(c *dash.Client) error { _, err := c.FetchTasks(t.Context(), "bench-7", "key"); return err },
		"ClaimTask":  func(c *dash.Client) error { _, err := c.ClaimTask(t.Context(), "bench-7", "key", "task-1"); return err },
		"RenewTaskLease": func(c *dash.Client) error {
			_, err := c.RenewTaskLease(t.Context(), "bench-7", "key", "task-1", "claim-9")
			return err
		},
		"ReportTaskUpdate": func(c *dash.Client) error {
			_, err := c.ReportTaskUpdate(t.Context(), "bench-7", "key", update)
			return err
		},
		"ReportTaskResult": func(c *dash.Client) error { return c.ReportTaskResult(t.Context(), "bench-7", "key", result) },
	}
	answers := []struct {
		name   string
		status int
		body   string
		want   error
	}{
		{"not claimable", http.StatusConflict, `{"code":"TASK_NOT_CLAIMABLE"}`, dash.ErrTaskNotClaimable},
		{"lease lost", http.StatusConflict, `{"code":"TASK_LEASE_LOST"}`, dash.ErrTaskLeaseLost},
		{"credentials revoked", http.StatusConflict, `{"code":"CREDENTIALS_REVOKED"}`, dash.ErrCredentialsRevoked},
		{"not permitted", http.StatusForbidden, ``, dash.ErrTasksNotPermitted},
		{"key rejected", http.StatusUnauthorized, ``, dash.ErrKeyRejected},
	}

	for callName, call := range calls {
		for _, answer := range answers {
			t.Run(callName+" "+answer.name, func(t *testing.T) {
				client, _ := tasksServer(t, answer.status, answer.body)

				if err := call(client); !errors.Is(err, answer.want) {
					t.Errorf("%s answered %d %s with %v, want %v", callName, answer.status, answer.body, err, answer.want)
				}
			})
		}
	}
}

func TestTaskCallsWrapOtherFailures(t *testing.T) {
	tests := map[string]struct {
		status int
		body   string
	}{
		"server error":             {http.StatusInternalServerError, ``},
		"conflict of another kind": {http.StatusConflict, `{"code":"SOMETHING_ELSE"}`},
		"conflict without a code":  {http.StatusConflict, `nope`},
	}
	for name, test := range tests {
		t.Run(name, func(t *testing.T) {
			client, _ := tasksServer(t, test.status, test.body)

			_, err := client.FetchTasks(t.Context(), "bench-7", "key")

			var status *dash.StatusError
			if !errors.As(err, &status) || status.Status != test.status {
				t.Errorf("FetchTasks() = %v, want a StatusError with status %d", err, test.status)
			}
			if errors.Is(err, dash.ErrTaskLeaseLost) || errors.Is(err, dash.ErrTaskNotClaimable) || errors.Is(err, dash.ErrTasksNotPermitted) {
				t.Errorf("FetchTasks() = %v, want none of the task sentinels", err)
			}
		})
	}
}

func TestTaskCallsRefuseAnOversizeAnswer(t *testing.T) {
	client, _ := tasksServer(t, http.StatusOK, `{"offers":[],"held":[],"padding":"`+strings.Repeat("x", 2<<20)+`"}`)

	if _, err := client.FetchTasks(t.Context(), "bench-7", "key"); err == nil {
		t.Error("FetchTasks() accepted an answer over the size limit")
	}
}

func TestTaskCallsReportAnUnreachableDash(t *testing.T) {
	closed := httptest.NewServer(http.NotFoundHandler())
	closedURL := closed.URL
	closed.Close()

	client, err := dash.New(closedURL, nil)
	if err != nil {
		t.Fatal(err)
	}

	if _, err := client.FetchTasks(t.Context(), "bench-7", "key"); err == nil {
		t.Error("FetchTasks() succeeded without a Dash to reach")
	}
}

func TestTaskCallsRefuseAnEmptyTaskIDWithoutSendingARequest(t *testing.T) {
	calls := map[string]func(*dash.Client) error{
		"ClaimTask": func(c *dash.Client) error { _, err := c.ClaimTask(t.Context(), "bench-7", "key", ""); return err },
		"RenewTaskLease": func(c *dash.Client) error {
			_, err := c.RenewTaskLease(t.Context(), "bench-7", "key", "", "claim-9")
			return err
		},
		"ReportTaskUpdate": func(c *dash.Client) error {
			_, err := c.ReportTaskUpdate(t.Context(), "bench-7", "key", standards.TaskUpdateV1{Payload: standards.TaskUpdateV1Payload{ClaimID: "claim-9", State: "running"}})
			return err
		},
		"ReportTaskResult": func(c *dash.Client) error {
			return c.ReportTaskResult(t.Context(), "bench-7", "key", standards.TaskResultV1{Payload: standards.TaskResultV1Payload{ClaimID: "claim-9"}})
		},
		"ClaimTask with a dot id": func(c *dash.Client) error { _, err := c.ClaimTask(t.Context(), "bench-7", "key", ".."); return err },
	}
	for name, call := range calls {
		t.Run(name, func(t *testing.T) {
			requests := 0
			server := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { requests++ }))
			t.Cleanup(server.Close)
			client, err := dash.New(server.URL, nil)
			if err != nil {
				t.Fatal(err)
			}

			if err := call(client); err == nil {
				t.Errorf("%s accepted an unusable task id", name)
			}
			if requests != 0 {
				t.Errorf("%s sent %d requests, want none", name, requests)
			}
		})
	}
}

func TestTaskCallsSendATaskIDAsOneEscapedSegment(t *testing.T) {
	const id = "a/b c%"
	const wantPath = "/api/benches/bench-7/tasks/a%2Fb%20c%25/"
	update := standards.TaskUpdateV1{Payload: standards.TaskUpdateV1Payload{TaskID: id, ClaimID: "claim-9", State: "running"}}
	result := standards.TaskResultV1{Payload: standards.TaskResultV1Payload{TaskID: id, ClaimID: "claim-9"}}
	calls := map[string]struct {
		action string
		call   func(*dash.Client) error
	}{
		"ClaimTask": {"claim", func(c *dash.Client) error { _, err := c.ClaimTask(t.Context(), "bench-7", "key", id); return err }},
		"RenewTaskLease": {"lease", func(c *dash.Client) error {
			_, err := c.RenewTaskLease(t.Context(), "bench-7", "key", id, "claim-9")
			return err
		}},
		"ReportTaskUpdate": {"updates", func(c *dash.Client) error {
			_, err := c.ReportTaskUpdate(t.Context(), "bench-7", "key", update)
			return err
		}},
		"ReportTaskResult": {"result", func(c *dash.Client) error { return c.ReportTaskResult(t.Context(), "bench-7", "key", result) }},
	}
	for name, test := range calls {
		t.Run(name, func(t *testing.T) {
			client, seen := tasksServer(t, http.StatusOK, "{}")

			_ = test.call(client)

			if want := wantPath + test.action; seen.escapedPath != want {
				t.Errorf("%s sent the path %q, want %q", name, seen.escapedPath, want)
			}
		})
	}
}

func TestRunCredentialsSendsTheClaimAndReadsTheAnswer(t *testing.T) {
	client, seen := tasksServer(t, http.StatusOK,
		`{"github":{"token":"fake-gh","expiresAt":"2026-12-01T10:00:00Z","slug":"fake-app","botLogin":"fake-app[bot]"},`+
			`"claude":{"tokenId":"token-1","token":"fake-claude"},"name":"Reviewer","persona":null,"plugins":["a@market"]}`)

	got, err := client.RunCredentials(t.Context(), "bench-7", "key", "task-1", "claim-1")
	if err != nil {
		t.Fatalf("RunCredentials() failed: %v", err)
	}

	want := dash.RunCredentials{
		GitHub:  &dash.GitHubCredential{Token: "fake-gh", Slug: "fake-app", ExpiresAt: time.Date(2026, 12, 1, 10, 0, 0, 0, time.UTC)},
		Claude:  dash.ClaudeCredential{TokenID: "token-1", Token: "fake-claude"},
		Name:    "Reviewer",
		Plugins: []string{"a@market"},
	}
	if diff := cmp.Diff(want, got); diff != "" {
		t.Errorf("RunCredentials() (-want +got):\n%s", diff)
	}
	if seen.method != http.MethodPost || seen.path != "/api/benches/bench-7/tasks/task-1/run-credentials" || seen.body != `{"claimId":"claim-1"}` {
		t.Errorf("request = %+v, want a POST of the claim to the run-credentials route", *seen)
	}
}

func TestRunCredentialsRefusals(t *testing.T) {
	cases := []struct {
		name   string
		status int
		body   string
		want   string
	}{
		{"a lost lease", http.StatusConflict, `{"code":"TASK_LEASE_LOST"}`, dash.ErrTaskLeaseLost.Error()},
		{"a broken identity", http.StatusConflict, `{"code":"AGENT_IDENTITY_BROKEN"}`, "AGENT_IDENTITY_BROKEN"},
		{"GitHub out of reach", http.StatusBadGateway, `{"code":"GITHUB_UNREACHABLE"}`, "GITHUB_UNREACHABLE"},
		{"no Claude token in the answer", http.StatusOK, `{"github":null,"name":"Reviewer","claude":{"tokenId":"t","token":""}}`, "there is no Claude token"},
		{"a GitHub token with no expiry", http.StatusOK, `{"github":{"token":"fake-gh","slug":"fake-app"},"name":"Reviewer","claude":{"tokenId":"t","token":"fake-claude"}}`, "the GitHub identity is incomplete"},
		{"no agent name in the answer", http.StatusOK, `{"github":null,"claude":{"tokenId":"t","token":"fake-claude"}}`, "there is no agent name"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			client, _ := tasksServer(t, tc.status, tc.body)

			_, err := client.RunCredentials(t.Context(), "bench-7", "key", "task-1", "claim-1")
			if err == nil || !strings.Contains(err.Error(), tc.want) {
				t.Errorf("RunCredentials() error = %v, want it to contain %q", err, tc.want)
			}
		})
	}
}

func TestRenewTaskLeaseReadsWhetherTheCredentialsWereRevoked(t *testing.T) {
	cases := []struct {
		name string
		body string
		want bool
	}{
		{"revoked", `{"leaseExpiresAt":"2026-12-01T09:02:00Z","cancelRequested":false,"credentialsRevoked":true}`, true},
		{"a Dash that does not say", `{"leaseExpiresAt":"2026-12-01T09:02:00Z","cancelRequested":false}`, false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			client, _ := tasksServer(t, http.StatusOK, tc.body)

			lease, err := client.RenewTaskLease(t.Context(), "bench-7", "key", "task-1", "claim-1")

			if err != nil || lease.CredentialsRevoked != tc.want {
				t.Errorf("RenewTaskLease() of %s = %+v, %v; want CredentialsRevoked %v", tc.body, lease, err, tc.want)
			}
		})
	}
}
