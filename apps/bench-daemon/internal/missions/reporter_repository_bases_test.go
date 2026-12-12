package missions_test

import (
	"encoding/json"
	"testing"

	"github.com/google/go-cmp/cmp"
)

// statusWithTicketRepository returns the real flight-rules output with the first
// startable item's ticket repository set to repository.
func statusWithTicketRepository(t *testing.T, repository string) string {
	t.Helper()

	var status map[string]any
	if err := json.Unmarshal([]byte(fixtureStatus(t, "flight-rules-repository-bases", "")), &status); err != nil {
		t.Fatal(err)
	}
	startable, ok := status["startable"].([]any)
	if !ok || len(startable) == 0 {
		t.Fatalf("startable = %v, want at least one item", status["startable"])
	}
	first, ok := startable[0].(map[string]any)
	if !ok {
		t.Fatalf("startable[0] = %v, want an item", startable[0])
	}
	ticket, ok := first["ticket"].(map[string]any)
	if !ok {
		t.Fatalf("startable[0].ticket = %v, want a ticket", first["ticket"])
	}
	ticket["repository"] = repository

	encoded, err := json.Marshal(status)
	if err != nil {
		t.Fatal(err)
	}

	return string(encoded)
}

func TestReporterSendsTicketRepositoriesAndBasesUnchanged(t *testing.T) {
	b := newBench(t)
	b.printing(statusWithTicketRepository(t, "good-ground-collective/dash"), 0)
	b.record("s1", "888", "example/widgets")
	b.working("s1")
	stop := b.run(b.reporter(t))

	waitFor(t, "the report", func() bool { return len(b.server.MissionReports()) == 1 })
	stop()

	status := b.server.MissionReports()[0].Payload.Status
	if len(status.Startable) < 2 {
		t.Fatalf("startable = %d items, want at least 2", len(status.Startable))
	}
	if repository := status.Startable[0].Ticket.Repository; repository == nil || *repository != "good-ground-collective/dash" {
		t.Errorf("startable[0].ticket.repository = %v, want good-ground-collective/dash", repository)
	}
	if repository := status.Startable[1].Ticket.Repository; repository != nil {
		t.Errorf("startable[1].ticket.repository = %q, want nil, as the program printed null", *repository)
	}
	if status.Run == nil {
		t.Fatal("run = nil, want the stored run kept")
	}
	want := map[string]string{
		"good-ground-collective/flight-rules": "release/3.x",
		"good-ground-collective/dash":         "main",
	}
	if diff := cmp.Diff(want, map[string]string(status.Run.GoAhead.Bases)); diff != "" {
		t.Errorf("run.goAhead.bases (-want +got):\n%s", diff)
	}
	if b.out.String() != "" {
		t.Errorf("logged %q, want nothing for a clean report", b.out.String())
	}
}
