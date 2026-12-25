package missions_test

import (
	"testing"

	"github.com/google/go-cmp/cmp"
)

func TestReporterSendsPlannedWaves(t *testing.T) {
	b := newBench(t)
	b.printing(fixtureStatus(t, "planned-wave", ""), 0)
	b.record("s1", "1130", "example/widgets")
	b.working("s1")
	stop := b.run(b.reporter(t))

	waitFor(t, "the report", func() bool { return len(b.server.MissionReports()) == 1 })
	stop()

	status := b.server.MissionReports()[0].Payload.Status
	got := map[string]int{}
	for _, item := range status.Done {
		if item.PlannedWave != nil {
			got[item.Ticket.ID] = *item.PlannedWave
		}
	}
	for _, item := range status.Startable {
		if item.PlannedWave != nil {
			got[item.Ticket.ID] = *item.PlannedWave
		}
	}
	for _, item := range status.Blocked {
		if item.PlannedWave != nil {
			got[item.Ticket.ID] = *item.PlannedWave
		}
	}
	want := map[string]int{"10": 0, "11": 1, "12": 1, "13": 2}
	if diff := cmp.Diff(want, got); diff != "" {
		t.Errorf("plannedWave by ticket (-want +got):\n%s", diff)
	}
}
