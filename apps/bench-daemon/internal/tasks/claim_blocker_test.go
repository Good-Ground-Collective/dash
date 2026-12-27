package tasks_test

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/harness"
)

func TestSupervisorTakesNoTaskWhileTheClaudeSettingsRedirectTheToken(t *testing.T) {
	configDir := t.TempDir()
	settings := filepath.Join(configDir, "settings.json")
	if err := os.WriteFile(settings, []byte(`{"apiKeyHelper":"/bin/fake-key-helper"}`), 0o600); err != nil {
		t.Fatal(err)
	}
	b := newBench(t, "done")
	b.supervisor.ClaudeSettings = harness.ClaudeSettings{ConfigDir: configDir}
	b.server.QueueTask("May I?")

	if reason := b.supervisor.Reason(t.Context()); !strings.Contains(reason, "apiKeyHelper") || !strings.Contains(reason, settings) {
		t.Errorf("Reason() before the first poll = %q, want it to name apiKeyHelper and %s", reason, settings)
	}
	b.start()
	waitFor(t, "several polls", func() bool { return b.link.fetched() >= 5 })

	if claimed := b.link.claimed(); len(claimed) != 0 {
		t.Errorf("claimed %v while the settings redirect the token, want nothing", claimed)
	}
	if reason := b.supervisor.Reason(t.Context()); strings.Contains(reason, "fake-key-helper") {
		t.Errorf("Reason() = %q, want no value from the settings", reason)
	}

	if err := os.Remove(settings); err != nil {
		t.Fatal(err)
	}
	b.waitForResult()

	if reason := b.supervisor.Reason(t.Context()); reason != "" {
		t.Errorf("Reason() once the settings are gone = %q, want empty", reason)
	}
	log := b.output.String()
	for _, want := range []string{"Taking no tasks: ", "this bench can take tasks again"} {
		if got := strings.Count(log, want); got != 1 {
			t.Errorf("log %q holds %q %d times, want once", log, want, got)
		}
	}
}

func TestSupervisorStopsClaimingWhenTheClaudeSettingsStartToBlock(t *testing.T) {
	b := newBench(t, "done")
	settings := &fixedSettings{}
	b.supervisor.ClaudeSettings = settings
	b.start()
	waitFor(t, "the first polls", func() bool { return b.link.fetched() >= 2 })

	settings.mu.Lock()
	settings.reason = "the settings block"
	settings.mu.Unlock()
	seen := b.link.fetched()
	waitFor(t, "a poll that sees the settings", func() bool { return b.link.fetched() >= seen+2 })
	b.server.QueueTask("May I?")
	time.Sleep(50 * time.Millisecond)

	if claimed := b.link.claimed(); len(claimed) != 0 {
		t.Errorf("claimed %v after the settings started to block, want nothing", claimed)
	}
}
