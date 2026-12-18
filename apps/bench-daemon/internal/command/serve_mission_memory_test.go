package command_test

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dashtest"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/missions"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const widgetsMemory = `{"scope":{"repository":"acme/widgets","kind":"epic","id":"352"},"notes":[]}`

func memoryBench(t *testing.T) servedBench {
	t.Helper()

	s := missionBench(t, false)
	s.daemon.MissionMemory = &missions.MemoryKeeper{Tick: 5 * time.Millisecond}
	s.server.SetMissionMemory("acme/widgets", "epic", "352", widgetsMemory)
	return s
}

func TestServeCreatesTheMissionMemoryFolderAtStart(t *testing.T) {
	s := serveBench(t, dashtest.Options{})
	s.daemon.MailboxRoot = filepath.Join(s.dir, "agentic")
	s.daemon.MissionMemory = &missions.MemoryKeeper{Tick: 5 * time.Millisecond}
	s.start(t)

	waitFor(t, "the mission memory folder", func() bool {
		info, err := os.Stat(s.state.MissionMemory())
		return err == nil && info.IsDir()
	})
	s.stop()
}

func TestServeWritesTheMissionMemoryCopyFromDash(t *testing.T) {
	s := memoryBench(t)
	s.start(t)

	key, _ := standards.MissionScopeKeyOf("epic", "352", "acme/widgets")
	path := filepath.Join(s.state.MissionMemory(), key.Name()+".json")
	waitFor(t, "the copy", func() bool { _, err := os.Stat(path); return err == nil })
	s.stop()

	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	var got struct {
		ETag   string          `json:"etag"`
		Memory json.RawMessage `json:"memory"`
	}
	if err := json.Unmarshal(raw, &got); err != nil {
		t.Fatal(err)
	}
	if got.ETag == "" || string(got.Memory) != widgetsMemory {
		t.Errorf("copy = %s, want the memory Dash sent under its ETag", raw)
	}
	if requests := s.server.MissionMemoryRequests(); len(requests) == 0 || requests[0].Get("repository") != "acme/widgets" || requests[0].Get("id") != "352" {
		t.Errorf("Dash was asked %v, want acme/widgets epic 352", requests)
	}
}
