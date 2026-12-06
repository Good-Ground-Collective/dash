package command_test

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dashtest"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/harness"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/missions"
)

const widgetsEpicStatus = `{"v":1,"scope":{"kind":"epic","id":"352","title":"Mission status"},"epicInFlight":"352","complete":false,"next":["start"],"counts":{"startable":0,"inFlight":0,"mergeable":0,"awaitingHuman":0,"blocked":0,"done":0},"startable":[],"inFlight":[],"mergeable":[],"awaitingHuman":[],"blocked":[],"done":[],"crossEpicEdges":[],"cycles":[],"warnings":[]}`

func missionBench(t *testing.T, installed bool) servedBench {
	t.Helper()

	s := serveBench(t, dashtest.Options{})
	s.daemon.MailboxRoot = filepath.Join(s.dir, "agentic")

	programs := filepath.Join(s.dir, "programs")
	checkout := filepath.Join(s.dir, "checkout")
	for _, path := range []string{programs, checkout, s.state.Missions(), s.state.Outbox()} {
		if err := os.MkdirAll(path, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	if installed {
		script := fmt.Sprintf("#!/bin/sh\ncat <<'JSON'\n%s\nJSON\n", widgetsEpicStatus)
		if err := os.WriteFile(filepath.Join(programs, "flight-rules"), []byte(script), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	s.daemon.Missions = &missions.Reporter{
		Runner: harness.ExecRunner{Dirs: []string{programs, "/usr/bin", "/bin"}},
		Tick:   5 * time.Millisecond,
	}

	record, err := json.Marshal(map[string]string{
		"sessionId": "s1", "harness": "claude-code", "kind": "epic", "id": "352",
		"cwd": checkout, "repository": "acme/widgets", "startedAt": "2026-12-05T10:00:00.000Z",
	})
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(s.state.Missions(), "s1.json"), record, 0o600); err != nil {
		t.Fatal(err)
	}

	beat := fmt.Sprintf(`{"schemaVersion":"1.0","kind":"agent.heartbeat","id":"s1-1","emittedAt":%q,"payload":{"sessionId":"s1","seq":1,"harness":"claude-code","status":"working"}}`+"\n",
		time.Now().UTC().Format(time.RFC3339))
	if err := os.WriteFile(filepath.Join(s.state.Outbox(), "s1.jsonl"), []byte(beat), 0o644); err != nil {
		t.Fatal(err)
	}
	return s
}

func TestServeReportsMissionStatusUnderTheBenchKeyWhileHoldingTheClaim(t *testing.T) {
	s := missionBench(t, true)
	s.start(t)

	waitFor(t, "the mission report", func() bool { return len(s.server.MissionReports()) > 0 })
	s.stop()

	report := s.server.MissionReports()[0]
	if report.Kind != "mission.status" || report.Payload.Scope.ID != "352" || report.Payload.SessionID != "s1" ||
		report.Payload.Repository == nil || *report.Payload.Repository != "acme/widgets" {
		t.Errorf("report = %+v, want the mission.status for acme/widgets epic 352 of session s1", report)
	}
	for _, reporter := range s.server.MissionReporters() {
		if reporter != "bench-7" {
			t.Errorf("mission status reported as %q, want the bench id bench-7", reporter)
		}
	}
}

func TestServeReportsNoMissionStatusWithoutFlightRules(t *testing.T) {
	s := missionBench(t, false)
	s.start(t)

	waitFor(t, "the heartbeat", func() bool { return len(s.server.Heartbeats()) > 0 })
	time.Sleep(200 * time.Millisecond)
	s.stop()

	if got := s.server.MissionRequests(); got != 0 {
		t.Errorf("Dash received %d mission requests, want none without flight-rules", got)
	}
}
