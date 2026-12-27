package command_test

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dashtest"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/harness"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/mailbox"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
)

// leakingScript is an agent's runner that writes its credentials into an answer
// document, a permission question and a heartbeat, as a real run writes them.
const leakingScript = `read -r start
` + readyLine + `
secrets="$CLAUDE_CODE_OAUTH_TOKEN $GH_TOKEN"
session="$AGENTIC_STATE_DIR/session-1"
mkdir -p "$session/outbox" "$session/artifacts" "$DASH_STATE_DIR/outbox"
printf 'they are %s' "$secrets" > "$session/artifacts/content"
hash=$( (shasum -a 256 2>/dev/null || sha256sum) < "$session/artifacts/content" | cut -c1-64)
mv "$session/artifacts/content" "$session/artifacts/$hash"
printf '{"kind":"agent.artifact","id":"a-1","payload":{"artifactId":"2d8b4c5a-7e3f-4a0c-9b49-5f6e7d8c9a03","version":1,"sessionId":"session-1","variants":[{"content":{"sha256":"%s","mediaType":"text/markdown","bytes":1}}]}}' "$hash" > "$session/outbox/.a-1"
mv "$session/outbox/.a-1" "$session/outbox/a-1.json"
printf '{"kind":"agent.question","id":"q-1","payload":{"question":"echo %s"}}' "$secrets" > "$session/outbox/.q-1"
mv "$session/outbox/.q-1" "$session/outbox/q-1.json"
printf '{"kind":"agent.heartbeat","payload":{"sessionId":"session-1","seq":1,"summary":"I hold %s"}}\n' "$secrets" > "$DASH_STATE_DIR/outbox/session-1.jsonl"
echo '{"type":"result","outcome":"done","answer":"ok","errors":[],"durationMs":1}'
`

type mailboxEnvironment struct{ agentic, state string }

func (e mailboxEnvironment) Environment(context.Context) (tasks.Environment, error) {
	return tasks.Environment{ClaudePath: "/tools/claude", AgenticStateDir: e.agentic, DashStateDir: e.state}, nil
}

type noPlugins struct{}

func (noPlugins) Enabled(context.Context, string, string, []string) ([]harness.EnabledPlugin, error) {
	return nil, nil
}

func TestServeKeepsAnAgentRunsCredentialsOutOfWhatItForwards(t *testing.T) {
	const claude, github = "fake-claude-token-value", "fake-github-token-value"
	s := serveBench(t, dashtest.Options{})
	s.daemon.MailboxRoot = t.TempDir()
	t.Cleanup(func() {
		if err := os.Chmod(filepath.Join(s.daemon.MailboxRoot, ".tasks"), 0o700); err != nil {
			t.Errorf("restore the task state folder: %v", err)
		}
	})
	supervisor, _ := newTaskBench(t, leakingScript)
	supervisor.Env = mailboxEnvironment{agentic: s.daemon.MailboxRoot, state: s.state.Root}
	supervisor.Plugins = noPlugins{}
	supervisor.Masker = &mailbox.Masker{}
	s.daemon.Tasks = supervisor
	s.server.QueueAgentTask("Review it", "research", "6f1c2a4e-8b3d-4c5e-9f70-1a2b3c4d5e6f", dash.RunCredentials{
		GitHub: &dash.GitHubCredential{Token: github, Slug: "fake-app", ExpiresAt: time.Now().Add(time.Hour)},
		Claude: dash.ClaudeCredential{TokenID: "token-1", Token: claude},
		Name:   "Reviewer",
	})
	s.start(t)

	digest := sha256.Sum256([]byte("they are [redacted] [redacted]"))
	waitFor(t, "the envelopes and the heartbeat", func() bool {
		return len(s.server.MailboxEnvelopes()) >= 2 && len(s.server.HeartbeatEnvelopes()) >= 1
	})
	s.stop()

	uploads := s.server.ArtifactUploads()
	if len(uploads) != 1 || uploads[0].SHA256 != hex.EncodeToString(digest[:]) {
		t.Errorf("uploads = %+v, want only the masked answer document", uploads)
	}
	for _, sent := range slices.Concat(s.server.MailboxEnvelopes(), s.server.HeartbeatEnvelopes()) {
		if strings.Contains(sent, claude) || strings.Contains(sent, github) {
			t.Errorf("Dash received a credential in %s", sent)
		}
	}
}
