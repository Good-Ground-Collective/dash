package missions_test

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/missions"
)

func TestMemoryKeeperKeepsABoxedRunOnlyItsAssignedMissionsNotes(t *testing.T) {
	b := newMemoryBench(t)
	b.mission("s-1", "999", "owner/other")
	if err := os.MkdirAll(b.dir, 0o700); err != nil {
		t.Fatal(err)
	}
	forged := filepath.Join(b.dir, "forged.json")
	if err := os.WriteFile(forged, []byte("{}"), 0o600); err != nil {
		t.Fatal(err)
	}
	b.heartbeat("s-1")
	b.assigned = func() (missions.Assignment, error) {
		return missions.Assignment{Boxed: true, Sessions: []string{"s-1"}, Kind: "epic", ID: "7", Repository: "owner/repo"}, nil
	}
	b.run()

	waitFor(t, "the assigned notes, and the forged copy gone", func() bool {
		_, err := os.Stat(forged)
		return len(b.fetched()) > 0 && os.IsNotExist(err)
	})

	for _, call := range b.fetched() {
		if diff := cmp.Diff("owner/repo epic 7", call.repository+" "+call.kind+" "+call.id); diff != "" {
			t.Errorf("fetched (-want +got):\n%s", diff)
		}
	}
}

func TestReporterRunsABoxedRunsStatusInTheOwnersCloneForTheAssignedMission(t *testing.T) {
	b := newBench(t)
	b.installFlightRules("echo not-a-snapshot")
	forged := `{"sessionId":"s-1","harness":"claude-code","kind":"initiative","id":"999","cwd":"/forged","repository":"owner/other"}`
	if err := os.WriteFile(filepath.Join(b.records, "s-1.json"), []byte(forged), 0o600); err != nil {
		t.Fatal(err)
	}
	b.working("s-1")
	reporter := b.reporter(t)
	reporter.Assigned = func() (missions.Assignment, error) {
		return missions.Assignment{Boxed: true, Sessions: []string{"s-1"}, Kind: "epic", ID: "7", Repository: "owner/repo", Clone: b.cwd}, nil
	}
	stop := b.run(reporter)

	waitFor(t, "the command", func() bool { return len(b.runs()) > 0 })
	stop()

	clone, err := filepath.EvalSymlinks(b.cwd)
	if err != nil {
		t.Fatal(err)
	}
	if diff := cmp.Diff([]string{clone + "|mission status epic 7"}, b.runs()); diff != "" {
		t.Errorf("command (-want +got):\n%s", diff)
	}
}
