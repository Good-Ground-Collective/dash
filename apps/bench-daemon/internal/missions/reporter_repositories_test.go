package missions_test

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestReporterSendsRepositoriesWithoutClonePathsOrLocalPaths(t *testing.T) {
	tests := []struct {
		fixture string
		signals string
	}{
		{"flight-rules-repositories", "available"},
		{"flight-rules-ambiguous-clone", "unread"},
	}

	for _, test := range tests {
		t.Run(test.fixture, func(t *testing.T) {
			b := newBench(t)
			b.printing(fixtureStatus(t, test.fixture, ""), 0)
			b.record("s1", "888", "example/widgets")
			b.working("s1")
			stop := b.run(b.reporter(t))

			waitFor(t, "the report", func() bool { return len(b.server.MissionReports()) == 1 })
			stop()

			status := b.server.MissionReports()[0].Payload.Status
			if len(status.Repositories) != 1 {
				t.Fatalf("repositories = %d entries, want 1", len(status.Repositories))
			}
			if got := status.Repositories[0]; got.Repository != "Good-Ground-Collective/dash" || got.Signals != test.signals {
				t.Errorf("repositories[0] = %+v, want Good-Ground-Collective/dash with signals %s", got, test.signals)
			}
			sent, err := json.Marshal(b.server.MissionReports()[0])
			if err != nil {
				t.Fatalf("encode the report: %v", err)
			}
			for _, forbidden := range []string{"clonePath", "/private/tmp", "/Users/"} {
				if strings.Contains(string(sent), forbidden) {
					t.Errorf("the report contains %q: %s", forbidden, sent)
				}
			}
			if b.out.String() != "" {
				t.Errorf("logged %q, want nothing for a clean report", b.out.String())
			}
		})
	}
}

func TestReporterRedactsTheCandidateClonePathsOfAnAmbiguousClone(t *testing.T) {
	b := newBench(t)
	b.printing(fixtureStatus(t, "flight-rules-ambiguous-clone", ""), 0)
	b.record("s1", "888", "example/widgets")
	b.working("s1")
	stop := b.run(b.reporter(t))

	waitFor(t, "the report", func() bool { return len(b.server.MissionReports()) == 1 })
	stop()

	status := b.server.MissionReports()[0].Payload.Status
	if len(status.AwaitingHuman) == 0 {
		t.Fatalf("awaitingHuman = %d items, want at least 1", len(status.AwaitingHuman))
	}
	if len(status.AwaitingHuman[0].Reasons) == 0 {
		t.Fatalf("awaitingHuman[0] has no reasons")
	}
	if len(status.Repositories) != 1 {
		t.Fatalf("repositories = %d entries, want 1", len(status.Repositories))
	}
	want := "Good-Ground-Collective/dash has no single local clone: [local path], [local path]"
	if got := status.AwaitingHuman[0].Reasons[0].Detail; got != want {
		t.Errorf("reason detail = %q, want %q", got, want)
	}
	if status.AwaitingHuman[0].Repository == nil || *status.AwaitingHuman[0].Repository != "Good-Ground-Collective/dash" {
		t.Errorf("item repository = %v, want Good-Ground-Collective/dash", status.AwaitingHuman[0].Repository)
	}
	if warning := status.Repositories[0].Warning; warning == nil || *warning != want {
		t.Errorf("repository warning = %v, want %q", warning, want)
	}
}
