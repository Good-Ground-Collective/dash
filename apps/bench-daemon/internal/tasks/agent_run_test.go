package tasks_test

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/mailbox"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const (
	testAgentID     = "6f1c2a4e-8b3d-4c5e-9f70-1a2b3c4d5e6f"
	fakeClaudeToken = "fake-claude-token-value"
	fakeGitHubToken = "fake-github-token-value"
)

func agentCredentials() dash.RunCredentials {
	return dash.RunCredentials{
		GitHub:  &dash.GitHubCredential{Token: fakeGitHubToken, Slug: "fake-app", ExpiresAt: time.Now().Add(time.Hour).UTC()},
		Claude:  dash.ClaudeCredential{TokenID: "token-1", Token: fakeClaudeToken},
		Name:    "Reviewer",
		Persona: "Be exact.",
		Plugins: []string{"flight-rules@flight-rules"},
	}
}

// inheritCredentials gives the daemon credentials of its own, which no runner
// may see.
func inheritCredentials(b *bench) {
	inherited := b.supervisor.Environ
	b.supervisor.Environ = func() []string {
		env := inherited()
		for _, name := range credentialVariables {
			env = append(env, name+"=inherited")
		}
		return env
	}
}

func (b *bench) runnerFiles(taskID string) (env map[string]string, start map[string]any) {
	b.t.Helper()

	if err := json.Unmarshal([]byte(b.file("env-"+taskID+".json")), &env); err != nil {
		b.t.Fatalf("decode the environment: %v", err)
	}
	if err := json.Unmarshal([]byte(b.file("start-"+taskID+".json")), &start); err != nil {
		b.t.Fatalf("decode the start line: %v", err)
	}
	return env, start
}

func credentialsIn(env map[string]string) map[string]string {
	got := map[string]string{}
	for _, name := range credentialVariables {
		if value, set := env[name]; set {
			got[name] = value
		}
	}
	return got
}

func TestSupervisorGivesTheRunnerOnlyTheCredentialsOfItsAgent(t *testing.T) {
	withoutGitHub := agentCredentials()
	withoutGitHub.GitHub = nil

	cases := []struct {
		name        string
		credentials dash.RunCredentials
		want        map[string]string
	}{
		{"an agent with a GitHub identity", agentCredentials(), map[string]string{
			"CLAUDE_CODE_OAUTH_TOKEN":      fakeClaudeToken,
			"OTEL_RESOURCE_ATTRIBUTES":     "dash.claude_token_id=token-1",
			"FLIGHT_RULES_GITHUB_APP_SLUG": "fake-app",
			"GH_TOKEN":                     fakeGitHubToken,
		}},
		{"an agent without one", withoutGitHub, map[string]string{
			"CLAUDE_CODE_OAUTH_TOKEN":  fakeClaudeToken,
			"OTEL_RESOURCE_ATTRIBUTES": "dash.claude_token_id=token-1",
		}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			b := newBench(t, "done")
			inheritCredentials(b)
			taskID := b.server.QueueAgentTask("Review it", "research", testAgentID, tc.credentials)
			b.start()
			b.waitForResult()

			env, start := b.runnerFiles(taskID)
			if tc.credentials.GitHub != nil {
				tc.want["FLIGHT_RULES_GITHUB_APP_TOKEN_FILE"] = b.tokenPath(taskID)
			}
			if diff := cmp.Diff(tc.want, credentialsIn(env)); diff != "" {
				t.Errorf("runner credentials differ (-want +got):\n%s", diff)
			}
			wantAgent := map[string]any{
				"id":             testAgentID,
				"name":           "Reviewer",
				"persona":        "Be exact.",
				"enablePlugins":  []any{"flight-rules@flight-rules"},
				"disablePlugins": []any{"superpowers@claude-plugins-official"},
			}
			if diff := cmp.Diff(wantAgent, start["agent"]); diff != "" {
				t.Errorf("start line agent differs (-want +got):\n%s", diff)
			}
			for _, secret := range []string{fakeClaudeToken, fakeGitHubToken} {
				if line := b.file("start-" + taskID + ".json"); strings.Contains(line, secret) {
					t.Errorf("start line %s carries the credential %s", line, secret)
				}
				if log := b.output.String(); strings.Contains(log, secret) {
					t.Errorf("log %q carries the credential %s", log, secret)
				}
			}
		})
	}
}

func TestSupervisorStripsInheritedCredentialsFromATaskWithoutAnAgent(t *testing.T) {
	b := newBench(t, "done")
	inheritCredentials(b)
	taskID := b.server.QueueTask("Why?")
	b.start()
	b.waitForResult()

	env, start := b.runnerFiles(taskID)
	want := map[string]string{}
	for _, name := range []string{
		"OTEL_RESOURCE_ATTRIBUTES", "ANTHROPIC_BASE_URL",
		"CLAUDE_CODE_USE_BEDROCK", "CLAUDE_CODE_USE_VERTEX", "CLAUDE_CODE_USE_FOUNDRY", "CLAUDE_CODE_USE_MANTLE",
		"CLAUDE_CODE_USE_ANTHROPIC_AWS", "CLAUDE_CODE_USE_ANTHROPIC_GOOGLE_CLOUD",
	} {
		want[name] = "inherited"
	}
	if diff := cmp.Diff(want, credentialsIn(env)); diff != "" {
		t.Errorf("runner credentials differ (-want +got):\n%s", diff)
	}
	if agent, present := start["agent"]; present {
		t.Errorf("start line agent = %v, want none", agent)
	}
}

func TestSupervisorFailsAnAgentTaskItCannotPrepare(t *testing.T) {
	cases := []struct {
		name        string
		arrange     func(*bench)
		wantCode    string
		wantMessage string
	}{
		{
			"Dash has no credentials to give",
			func(b *bench) { b.server.RefuseRunCredentials("CLAUDE_TOKEN_UNAVAILABLE") },
			"credentials_unavailable", "CLAUDE_TOKEN_UNAVAILABLE",
		},
		{
			"the plugins cannot be listed",
			func(b *bench) { b.supervisor.Plugins = staticPlugins{err: errors.New("claude would not answer")} },
			"runner_error", "claude would not answer",
		},
		{
			"there are more plugins to turn off than a run takes",
			func(b *bench) {
				enabled := make([]string, 51)
				for i := range enabled {
					enabled[i] = fmt.Sprintf("p%d@m", i+1)
				}
				b.supervisor.Plugins = staticPlugins{enabled: enabled}
			},
			"runner_error", "plugins to turn off",
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			b := newBench(t, "done")
			tc.arrange(b)
			b.server.QueueAgentTask("Review it", "research", testAgentID, agentCredentials())
			b.start()

			got := b.waitForResult().Payload
			if got.Outcome != standards.TaskResultV1PayloadOutcomeFailed || got.Failure == nil || got.Failure.Code != tc.wantCode {
				t.Fatalf("result = %q %+v, want failed %s", got.Outcome, got.Failure, tc.wantCode)
			}
			if !strings.Contains(got.Failure.Message, tc.wantMessage) {
				t.Errorf("failure message = %q, want it to contain %q", got.Failure.Message, tc.wantMessage)
			}
			if started := b.runner.started(); started != 0 {
				t.Errorf("started %d runners, want 0", started)
			}
		})
	}
}

func TestSupervisorMasksFetchedCredentialsInWhatItReports(t *testing.T) {
	for _, behaviour := range []string{"leak", "leak-in-result"} {
		t.Run(behaviour, func(t *testing.T) {
			b := newBench(t, behaviour)
			b.server.QueueAgentTask("Review it", "research", testAgentID, agentCredentials())
			b.start()

			got := b.waitForResult().Payload.Failure
			if got == nil || !strings.Contains(got.Message, "[redacted]") {
				t.Fatalf("failure = %+v, want a message with the credential masked", got)
			}
			if strings.Contains(got.Message, fakeClaudeToken) || strings.Contains(got.Message, fakeGitHubToken) {
				t.Errorf("failure message = %q, want no credential", got.Message)
			}
		})
	}
}

func TestSupervisorRelaysRateLimitReadings(t *testing.T) {
	cases := []struct {
		name     string
		failures int
	}{
		{"Dash takes the update", 0},
		{"Dash is out of reach at first", 1},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			b := newBench(t, "rate-limit")
			b.link.readingUpdateFailures = tc.failures
			b.server.QueueTask("How much is left?")
			b.start()
			b.waitForResult()

			var got []standards.TaskUpdateV1PayloadRateLimit
			for _, message := range b.updates() {
				if reading := message.Payload.RateLimit; reading != nil {
					if message.SchemaVersion != "1.2" || message.Payload.State != "running" {
						t.Errorf("update = version %s state %s, want 1.2 running", message.SchemaVersion, message.Payload.State)
					}
					got = append(got, *reading)
				}
			}
			want := []standards.TaskUpdateV1PayloadRateLimit{{
				Status:        "allowed_warning",
				Utilization:   new(0.8),
				ResetsAt:      new(time.Date(2026, 12, 1, 14, 0, 0, 0, time.UTC)),
				RateLimitType: new("seven_day"),
				ObservedAt:    time.Date(2026, 12, 1, 9, 0, 1, 0, time.UTC),
			}, {
				Status:     "something_new",
				ObservedAt: time.Date(2026, 12, 1, 9, 0, 2, 0, time.UTC),
			}}
			if diff := cmp.Diff(want, got); diff != "" {
				t.Errorf("readings differ (-want +got):\n%s", diff)
			}
		})
	}
}

func TestSupervisorMasksFetchedCredentialsInARateLimitStatus(t *testing.T) {
	b := newBench(t, "leak-in-reading")
	b.server.QueueAgentTask("How much is left?", "research", testAgentID, agentCredentials())
	b.start()
	b.waitForResult()

	var got []string
	for _, message := range b.updates() {
		if reading := message.Payload.RateLimit; reading != nil {
			got = append(got, reading.Status)
		}
	}
	if diff := cmp.Diff([]string{"holding [redacted]"}, got); diff != "" {
		t.Errorf("statuses differ (-want +got):\n%s", diff)
	}
}

// wantNoCredential reports each of the relayed texts that holds a fetched token,
// or the start of one.
func wantNoCredential(t *testing.T, what string, relayed ...string) {
	t.Helper()

	for _, text := range relayed {
		for _, secret := range []string{fakeClaudeToken, fakeGitHubToken} {
			if strings.Contains(text, secret[:len("fake-claude")]) {
				t.Errorf("%s = %q, want no part of the credential %s", what, text, secret)
			}
		}
	}
}

func TestSupervisorMasksFetchedCredentialsInWhatAChatRelays(t *testing.T) {
	b := newBench(t, "leak-in-chat")
	chat := b.server.QueueAgentTask("What do you hold?", "chat", testAgentID, agentCredentials())
	b.start()
	waitForTranscript(t, b, chat, 3)

	deltas := strings.Join(b.server.ChatDeltas(chat), "")
	if want := "holding [redacted] and [redacted] now"; deltas != want {
		t.Errorf("deltas = %q, want %q", deltas, want)
	}
	wantNoCredential(t, "deltas", deltas)
	for _, stored := range b.server.ChatTranscript(chat) {
		wantNoCredential(t, "transcript line", stored.Text, stored.ToolName)
		if !strings.Contains(stored.Text, "[redacted]") {
			t.Errorf("transcript line = %q, want the credential masked", stored.Text)
		}
	}
}

func TestSupervisorMasksAnEarlierLifesCredentialsInAResumedChat(t *testing.T) {
	rotated := agentCredentials()
	rotated.Claude = dash.ClaudeCredential{TokenID: "token-2", Token: "rotated-claude-value"}
	rotated.GitHub = &dash.GitHubCredential{Token: "rotated-github-value", Slug: "fake-app", ExpiresAt: time.Now().Add(time.Hour).UTC()}

	b := newBench(t, "leak-earlier-life")
	b.supervisor.Masker = &mailbox.Masker{}
	chat := b.server.QueueAgentTask("What did you hold?", "chat", testAgentID, agentCredentials())
	b.start()
	waitFor(t, "the chat to be reported resumable", func() bool { return b.server.IsResumable(chat) })

	b.server.RotateRunCredentials(chat, rotated)
	b.server.ResumeChat(chat)
	got := b.waitForResult().Payload

	if env, _ := b.runnerFiles(chat); env["CLAUDE_CODE_OAUTH_TOKEN"] != rotated.Claude.Token || env["GH_TOKEN"] != rotated.GitHub.Token {
		t.Fatalf("resumed runner CLAUDE_CODE_OAUTH_TOKEN = %q, GH_TOKEN = %q, want %q, %q",
			env["CLAUDE_CODE_OAUTH_TOKEN"], env["GH_TOKEN"], rotated.Claude.Token, rotated.GitHub.Token)
	}
	deltas := strings.Join(b.server.ChatDeltas(chat), "")
	if want := "holding [redacted] and [redacted] now"; deltas != want {
		t.Errorf("deltas = %q, want %q", deltas, want)
	}
	wantNoCredential(t, "deltas", deltas)
	transcript := b.server.ChatTranscript(chat)
	if len(transcript) != 2 {
		t.Fatalf("transcript = %+v, want the text and the tool line", transcript)
	}
	for _, stored := range transcript {
		wantNoCredential(t, "transcript line", stored.Text, stored.ToolName)
	}
	if got.Answer == nil {
		t.Fatalf("result = %+v, want an answer", got)
	}
	if want := "they were [redacted] and [redacted]"; *got.Answer != want {
		t.Errorf("answer = %q, want %q", *got.Answer, want)
	}
}

func TestSupervisorMasksFetchedCredentialsInADoneAnswer(t *testing.T) {
	b := newBench(t, "leak-in-answer")
	b.server.QueueAgentTask("What do you hold?", "research", testAgentID, agentCredentials())
	b.start()

	got := b.waitForResult().Payload
	if got.Answer == nil {
		t.Fatalf("result = %+v, want an answer", got)
	}
	if want := "they are [redacted] and [redacted]"; *got.Answer != want {
		t.Errorf("answer = %q, want %q", *got.Answer, want)
	}
}

func TestSupervisorMasksWhatARunLeavesInTheMailbox(t *testing.T) {
	b := newBench(t, "leak-to-mailbox")
	root := t.TempDir()
	restoreTaskStateAccess(t, root)
	b.supervisor.Masker = &mailbox.Masker{}
	b.supervisor.Env = staticEnv{tasks.Environment{ClaudePath: "/tools/claude", AgenticStateDir: root}}
	b.server.QueueAgentTask("Review it", "research", testAgentID, agentCredentials())
	b.start()
	b.waitForResult()

	raw, err := os.ReadFile(filepath.Join(root, "session-1", "outbox", "q-1.json"))
	if err != nil {
		t.Fatal(err)
	}
	if want := "echo [redacted] [redacted]"; !strings.Contains(string(raw), want) {
		t.Errorf("waiting question = %s, want it to hold %q", raw, want)
	}
}
