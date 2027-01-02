package tasks_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync/atomic"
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

// ghConfigDir is the gh config folder the task's runner was told of. It fails
// the test unless it was an empty 0700 folder in a run folder of the task.
func (b *bench) ghConfigDir(taskID string) string {
	b.t.Helper()

	env, _ := b.runnerFiles(taskID)
	dir := env["GH_CONFIG_DIR"]
	folder := filepath.Dir(dir)
	name := regexp.MustCompile("^" + regexp.QuoteMeta(taskID) + "-[0-9a-f]{16,}$")
	if filepath.Base(dir) != "gh" || filepath.Dir(folder) != filepath.Join(b.agentic, ".tasks") || !name.MatchString(filepath.Base(folder)) {
		b.t.Fatalf("GH_CONFIG_DIR = %q, want the gh folder of a run folder of %s", dir, taskID)
	}
	if got := env["GH_CONFIG_STATE"]; got != "700 0" {
		b.t.Errorf("GH_CONFIG_DIR mode and entries = %q, want an empty 0700 folder", got)
	}
	return dir
}

// wantedVariables are the credential variables a run of the task has: its Claude
// token, the settings that keep gh and git from the bench's logins and, with a
// GitHub token, what gives the run that token. Without one it has a GH_TOKEN
// that GitHub refuses.
func (b *bench) wantedVariables(taskID string, credentials dash.RunCredentials) map[string]string {
	b.t.Helper()

	want := map[string]string{
		"CLAUDE_CODE_OAUTH_TOKEN":  credentials.Claude.Token,
		"OTEL_RESOURCE_ATTRIBUTES": "dash.claude_token_id=" + credentials.Claude.TokenID,
		"GH_CONFIG_DIR":            b.ghConfigDir(taskID),
		"GIT_CONFIG_COUNT":         "1",
		"GIT_CONFIG_KEY_0":         "credential.helper",
		"GIT_CONFIG_VALUE_0":       "",
		"GIT_ASKPASS":              "",
		"JIRA_OAUTH_TOKEN_FILE":    filepath.Join(filepath.Dir(b.ghConfigDir(taskID)), "jira-token"),
	}
	github := credentials.GitHub
	if github == nil {
		want["GH_TOKEN"] = "no-github-access"
		return want
	}
	env, _ := b.runnerFiles(taskID)
	if !strings.Contains(env["GIT_CONFIG_VALUE_1"], "$FLIGHT_RULES_GITHUB_APP_TOKEN_FILE") {
		b.t.Errorf("GIT_CONFIG_VALUE_1 = %q, want a helper that reads the token file", env["GIT_CONFIG_VALUE_1"])
	}
	want["GIT_CONFIG_COUNT"] = "2"
	want["GIT_CONFIG_KEY_1"] = "credential.https://github.com.helper"
	want["GIT_CONFIG_VALUE_1"] = env["GIT_CONFIG_VALUE_1"]
	want["FLIGHT_RULES_GITHUB_APP_TOKEN_FILE"] = b.tokenPath(taskID)
	want["GH_TOKEN"] = github.Token
	if github.Slug != "" {
		want["FLIGHT_RULES_GITHUB_APP_SLUG"] = github.Slug
	}
	return want
}

func personalCredentials() dash.RunCredentials {
	return dash.RunCredentials{
		GitHub: &dash.GitHubCredential{Token: fakeGitHubToken, Login: "octocat", ExpiresAt: time.Now().Add(time.Hour).UTC()},
		Claude: dash.ClaudeCredential{TokenID: "personal-token-1", Token: fakeClaudeToken},
	}
}

func TestSupervisorGivesTheRunnerOnlyTheCredentialsOfItsAgent(t *testing.T) {
	withoutGitHub := agentCredentials()
	withoutGitHub.GitHub = nil

	cases := []struct {
		name        string
		credentials dash.RunCredentials
	}{
		{"an agent with a GitHub identity", agentCredentials()},
		{"an agent without one", withoutGitHub},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			b := newBench(t, "done")
			inheritCredentials(b)
			taskID := b.server.QueueAgentTask("Review it", "research", testAgentID, tc.credentials)
			b.start()
			b.waitForResult()

			env, start := b.runnerFiles(taskID)
			if diff := cmp.Diff(b.wantedVariables(taskID, tc.credentials), credentialsIn(env)); diff != "" {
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

func TestSupervisorRunsAPersonalTaskWithOnlyItsStartersCredentials(t *testing.T) {
	withoutGitHub := personalCredentials()
	withoutGitHub.GitHub = nil
	restricted := personalCredentials()
	restricted.Restricted = true

	cases := []struct {
		name        string
		kind        string
		credentials dash.RunCredentials
		wantLogged  bool
	}{
		{"with GitHub", "research", personalCredentials(), false},
		{"a restricted run", "research", restricted, false},
		{"without GitHub", "research", withoutGitHub, true},
		{"a chat without GitHub", "chat", withoutGitHub, true},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			behaviour := "done"
			if tc.kind == "chat" {
				behaviour = "idle-exit"
			}
			b := newBench(t, behaviour)
			inheritCredentials(b)
			if !tc.credentials.Restricted {
				b.supervisor.Plugins = staticPlugins{err: errors.New("an unrestricted run turns no plugin off")}
			}
			taskID := b.server.QueuePersonalTask("Why?", tc.kind, tc.credentials)
			stop := b.start()
			env, start := b.runnerFiles(taskID)
			waitFor(t, "the run to end", func() bool { return b.server.IsResumable(taskID) || len(b.server.TaskResults()) > 0 })
			stop()

			if diff := cmp.Diff(b.wantedVariables(taskID, tc.credentials), credentialsIn(env)); diff != "" {
				t.Errorf("runner credentials differ (-want +got):\n%s", diff)
			}
			if agent, present := start["agent"]; present {
				t.Errorf("start line agent = %v, want none", agent)
			}
			log := b.output.String()
			if got := strings.Contains(log, "task "+taskID+": this run has no GitHub access\n"); got != tc.wantLogged {
				t.Errorf("log %q says the run has no GitHub access: %v, want %v", log, got, tc.wantLogged)
			}
			wantNoCredential(t, "log", log)
		})
	}
}

func TestSupervisorReadsTheWorkOfATask(t *testing.T) {
	noWork := func(task *standards.TaskAssignedV1Payload) { task.Work = nil }
	cases := []struct {
		name     string
		agent    bool
		rework   func(*standards.TaskAssignedV1Payload)
		reanswer func(dash.RunCredentials) dash.RunCredentials
	}{
		{name: "no work and an agent", agent: true, rework: noWork},
		{name: "no work and no agent", rework: noWork},
		{name: "an agent task answered with no work", agent: true, reanswer: withWork("")},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			b := newBench(t, "done")
			b.link.rework, b.link.reanswer = tc.rework, tc.reanswer
			if tc.agent {
				b.server.QueueAgentTask("Review it", "research", testAgentID, agentCredentials())
			} else {
				b.server.QueuePersonalTask("Why?", "research", personalCredentials())
			}
			b.start()

			if got := b.waitForResult().Payload; got.Outcome != standards.TaskResultV1PayloadOutcomeDone {
				t.Errorf("result = %q %+v, want done", got.Outcome, got.Failure)
			}
		})
	}
}

// withWork changes the work the credentials are answered for.
func withWork(work string) func(dash.RunCredentials) dash.RunCredentials {
	return func(credentials dash.RunCredentials) dash.RunCredentials {
		credentials.Work = work
		return credentials
	}
}

func TestSupervisorFailsATaskItCannotPrepare(t *testing.T) {
	agent := func(b *bench) {
		b.server.QueueAgentTask("Review it", "research", testAgentID, agentCredentials())
	}
	personal := func(b *bench) { b.server.QueuePersonalTask("Why?", "research", personalCredentials()) }
	work := func(value string) func(*bench) {
		return func(b *bench) {
			b.link.rework = func(task *standards.TaskAssignedV1Payload) { task.Work = &value }
		}
	}
	refused := func(b *bench) { b.server.RefuseRunCredentials("CLAUDE_TOKEN_UNAVAILABLE") }

	cases := []struct {
		name        string
		queue       func(*bench)
		arrange     func(*bench)
		wantCode    string
		wantMessage string
		wantFetches int
	}{
		{"Dash has no credentials to give an agent", agent, refused, "credentials_unavailable", "CLAUDE_TOKEN_UNAVAILABLE", 1},
		{"Dash has no credentials to give a person", personal, refused, "credentials_unavailable", "CLAUDE_TOKEN_UNAVAILABLE", 1},
		{"a task with no agent and no credentials", func(b *bench) {
			b.server.QueuePersonalTask("Why?", "research", personalCredentials())
		}, func(b *bench) {
			b.link.Link = unreachableCredentials{b.link.Link}
		}, "credentials_unavailable", "out of reach", 1},
		{"an unknown work", personal, work("robot"), "credentials_unavailable", "whose credentials", 0},
		{"an unknown work of an agent task", agent, work("robot"), "credentials_unavailable", "whose credentials", 0},
		{"personal work with an agent", agent, work("personal"), "credentials_unavailable", "whose credentials", 0},
		{"agent work without an agent", personal, work("agent"), "credentials_unavailable", "whose credentials", 0},
		{"agent credentials for a personal task", personal, func(b *bench) {
			b.link.reanswer = withWork("agent")
		}, "credentials_unavailable", "not for the work", 1},
		{"credentials with no work for a personal task", personal, func(b *bench) {
			b.link.reanswer = withWork("")
		}, "credentials_unavailable", "not for the work", 1},
		{"personal credentials for an agent task", agent, func(b *bench) {
			b.link.reanswer = withWork("personal")
		}, "credentials_unavailable", "not for the work", 1},
		{
			"the plugins cannot be listed", agent,
			func(b *bench) { b.supervisor.Plugins = staticPlugins{err: errors.New("claude would not answer")} },
			"runner_error", "claude would not answer", 1,
		},
		{
			"there are more plugins to turn off than a run takes", agent,
			func(b *bench) {
				enabled := make([]string, 51)
				for i := range enabled {
					enabled[i] = fmt.Sprintf("p%d@m", i+1)
				}
				b.supervisor.Plugins = staticPlugins{enabled: enabled}
			},
			"runner_error", "plugins to turn off", 1,
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			b := newBench(t, "done")
			inheritCredentials(b)
			tc.arrange(b)
			tc.queue(b)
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
			if fetched := b.link.fetchedCredentials(); fetched != tc.wantFetches {
				t.Errorf("fetched credentials %d times, want %d", fetched, tc.wantFetches)
			}
			wantPreparations := 0
			if tc.wantCode != "credentials_unavailable" {
				wantPreparations = 1
			}
			if prepared := b.workspaces.preparations(); prepared != wantPreparations {
				t.Errorf("prepared %d workspaces, want %d", prepared, wantPreparations)
			}
		})
	}
}

// unreachableCredentials is a Link whose fetch of credentials fails.
type unreachableCredentials struct{ tasks.Link }

func (unreachableCredentials) RunCredentials(context.Context, string, string) (dash.RunCredentials, error) {
	return dash.RunCredentials{}, errors.New("the link to Dash is out of reach")
}

func TestSupervisorFetchesCredentialsBeforeItPreparesTheWorkspace(t *testing.T) {
	b := newBench(t, "done")
	var fetchedFirst atomic.Int64
	b.workspaces.onPrepare = func() { fetchedFirst.Store(int64(b.link.fetchedCredentials())) }
	b.server.QueuePersonalTask("Why?", "research", personalCredentials())
	b.start()
	b.waitForResult()

	if got := fetchedFirst.Load(); got != 1 {
		t.Errorf("credentials fetched before the workspace was prepared = %d, want 1", got)
	}
}

func TestSupervisorKeepsAResumedChatsFolderWhenItCannotFetchCredentialsUntilDashStopsListingIt(t *testing.T) {
	b := newBench(t, "idle-exit")
	b.server.HideOpenChats(true)
	busy := &tasks.Busy{}
	b.supervisor.Busy = busy
	chat := b.server.QueuePersonalTask("Hello?", "chat", personalCredentials())
	b.start()
	waitFor(t, "the chat to be reported resumable", func() bool { return b.server.IsResumable(chat) })
	if b.workspaces.wasReleased(chat) {
		t.Fatal("the folder of a resumable chat was released")
	}

	b.server.RefuseRunCredentials("CLAUDE_TOKEN_UNAVAILABLE")
	b.server.ResumeChat(chat)
	got := b.waitForResult().Payload

	if got.Failure == nil || got.Failure.Code != "credentials_unavailable" {
		t.Errorf("result = %q %+v, want failed credentials_unavailable", got.Outcome, got.Failure)
	}
	waitFor(t, "the run to have ended", func() bool { return busy.Running() == 0 })
	if kept, err := b.workspaces.Sessions(t.Context()); err != nil || len(kept) != 1 || kept[0].State != "resumable" {
		t.Fatalf("Sessions() = %+v, %v; want the chat kept as resumable", kept, err)
	}

	b.server.HideOpenChats(false)

	waitFor(t, "the folder to be released", func() bool { return b.workspaces.wasReleased(chat) })
	chats, err := b.workspaces.Sessions(t.Context())
	if err != nil || len(chats) != 0 {
		t.Errorf("Sessions() = %+v, %v; want the chat forgotten", chats, err)
	}
	if left, err := os.ReadDir(b.workspaces.Root); err != nil || len(left) != 0 {
		t.Errorf("workspaces left = %v, %v; want none", left, err)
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
	taskID := b.server.QueueAgentTask("Review it", "research", testAgentID, agentCredentials())
	b.start()
	b.waitForResult()

	raw, err := os.ReadFile(filepath.Join(b.stateRoots(taskID).MailboxRoot(), "session-1", "outbox", "q-1.json"))
	if err != nil {
		t.Fatal(err)
	}
	if want := "echo [redacted] [redacted]"; !strings.Contains(string(raw), want) {
		t.Errorf("waiting question = %s, want it to hold %q", raw, want)
	}
}
