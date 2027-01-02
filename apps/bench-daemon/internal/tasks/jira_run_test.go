package tasks_test

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/mailbox"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
)

const (
	firstJiraToken   = "first-jira-value-1"
	renewedJiraToken = "renewed-jira-value-2"
	laterJiraToken   = "later-jira-value-3"
	jiraCloudID      = "1b4e28ba-2fa1-11d2-883f-0016d3cca427"
)

func fakeJira(token string, expiresAt time.Time) *dash.JiraCredential {
	return &dash.JiraCredential{
		Token: token, ExpiresAt: expiresAt, CloudID: jiraCloudID, Site: "acme.atlassian.net",
		Project: "ABC", Repository: "acme/widgets", RequesterAccountID: "712020:abc",
	}
}

// logins are the credentials of an agent's run with the GitHub and Jira logins
// given, either of which may be nil.
func logins(github *dash.GitHubCredential, jira *dash.JiraCredential) dash.RunCredentials {
	credentials := agentCredentials()
	credentials.GitHub, credentials.Jira = github, jira
	return credentials
}

func fakeGitHub(token string, expiresAt time.Time) *dash.GitHubCredential {
	return &dash.GitHubCredential{Token: token, Slug: "fake-app", ExpiresAt: expiresAt}
}

// jiraTokenPath is the token file of Jira the task's runner was told of.
func (b *bench) jiraTokenPath(taskID string) string {
	b.t.Helper()

	env, _ := b.runnerFiles(taskID)
	path := env["JIRA_OAUTH_TOKEN_FILE"]
	if filepath.Base(path) != "jira-token" || filepath.Dir(filepath.Dir(path)) != filepath.Join(b.agentic, ".tasks") {
		b.t.Fatalf("JIRA_OAUTH_TOKEN_FILE = %q, want the jira-token of a run folder of %s", path, taskID)
	}
	return path
}

// holds says whether the file holds exactly content.
func holds(path, content string) bool {
	raw, err := os.ReadFile(path)
	return err == nil && string(raw) == content
}

// checkHolds reports a failure unless the file holds exactly want, and says
// whether it does.
func checkHolds(t *testing.T, path, want string) bool {
	t.Helper()

	raw, err := os.ReadFile(path)
	if err != nil || string(raw) != want {
		t.Errorf("ReadFile(%s) = %q, %v; want %q", path, raw, err, want)
		return false
	}
	return true
}

func absent(path string) bool {
	_, err := os.Stat(path)
	return errors.Is(err, fs.ErrNotExist)
}

// newJiraBench is a refresh bench with a flight-rules and a state folder it can
// write a config to.
func newJiraBench(t *testing.T, behaviour string) (*bench, *fakeClock) {
	t.Helper()

	b, clock, _ := newRefreshBench(t, behaviour, time.Hour)
	b.supervisor.Env = staticEnv{tasks.Environment{
		ClaudePath:      "/tools/claude",
		ToolDirs:        []string{"/tools/node"},
		FlightRulesPath: "/rules/bin/flight-rules",
		AgenticStateDir: b.agentic,
		DashStateDir:    t.TempDir(),
	}}
	return b, clock
}

func TestSupervisorRenewsEachLoginTheRunStartedWith(t *testing.T) {
	cases := []struct {
		name         string
		github, jira bool
	}{
		{name: "only Jira", jira: true},
		{name: "only GitHub", github: true},
		{name: "both", github: true, jira: true},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			b, clock := newJiraBench(t, "wait-for-cancel")
			soon, later := clock.read().Add(15*time.Minute), clock.read().Add(time.Hour)
			first, next := logins(nil, nil), logins(nil, nil)
			if tc.github {
				first.GitHub, next.GitHub = fakeGitHub(fakeGitHubToken, soon), fakeGitHub(nextGitHubToken, later)
			}
			if tc.jira {
				first.Jira, next.Jira = fakeJira(firstJiraToken, soon), fakeJira(renewedJiraToken, later)
			}
			taskID := b.server.QueueAgentTask("Review it", "research", testAgentID, first)
			b.start()
			jiraPath := b.jiraTokenPath(taskID)
			githubPath := filepath.Join(filepath.Dir(jiraPath), "github-token")
			if tc.jira {
				info, err := os.Stat(jiraPath)
				if err != nil {
					t.Fatal(err)
				}
				if got := info.Mode().Perm(); got != 0o600 {
					t.Errorf("Jira token file mode = %v, want 0600", got)
				}
			}

			b.server.RotateRunCredentials(taskID, next)
			clock.advance(6 * time.Minute)

			if tc.jira {
				waitFor(t, "the renewed Jira token", func() bool { return holds(jiraPath, renewedJiraToken) })
			}
			if tc.github {
				waitFor(t, "the renewed GitHub token", func() bool { return holds(githubPath, nextGitHubToken) })
			}
			if absent(jiraPath) == tc.jira || absent(githubPath) == tc.github {
				t.Errorf("Jira file gone: %t, GitHub file gone: %t; want only the files of %s", absent(jiraPath), absent(githubPath), tc.name)
			}
		})
	}
}

func TestSupervisorRenewsOneLoginWhenTheAnswerLacksTheOther(t *testing.T) {
	cases := []struct {
		name, unrenewed string
	}{
		{name: "no Jira login", unrenewed: "Jira"},
		{name: "no GitHub login", unrenewed: "GitHub"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			b, clock := newJiraBench(t, "wait-for-cancel")
			soon, later := clock.read().Add(15*time.Minute), clock.read().Add(time.Hour)
			taskID := b.server.QueueAgentTask("Review it", "research", testAgentID,
				logins(fakeGitHub(fakeGitHubToken, soon), fakeJira(firstJiraToken, soon)))
			stop := b.start()
			jiraPath := b.jiraTokenPath(taskID)
			githubPath := filepath.Join(filepath.Dir(jiraPath), "github-token")

			renewedPath, renewed, keptPath, kept := githubPath, nextGitHubToken, jiraPath, firstJiraToken
			answer := logins(fakeGitHub(nextGitHubToken, later), &dash.JiraCredential{Reason: "unavailable"})
			if tc.unrenewed == "GitHub" {
				renewedPath, renewed, keptPath, kept = jiraPath, renewedJiraToken, githubPath, fakeGitHubToken
				answer = logins(nil, fakeJira(renewedJiraToken, later))
			}
			b.server.RotateRunCredentials(taskID, answer)
			clock.advance(6 * time.Minute)

			waitFor(t, "the other token", func() bool { return holds(renewedPath, renewed) })
			seen := b.link.fetchedCredentials()
			waitFor(t, "the run to keep asking", func() bool { return b.link.fetchedCredentials() >= seen+2 })
			checkHolds(t, keptPath, kept)
			stop()
			want := "task " + taskID + ": could not refresh the " + tc.unrenewed + " token, will try again\n"
			if log := b.output.String(); !strings.Contains(log, want) {
				t.Errorf("log = %q, want it to hold %q", log, want)
			}
		})
	}
}

// TestSupervisorRenewsOneLoginWhenTheOthersFileCannotBeWritten also shows that
// a token whose file cannot be written is masked all the same, so it is masked
// before the file is to hold it.
func TestSupervisorRenewsOneLoginWhenTheOthersFileCannotBeWritten(t *testing.T) {
	cases := []struct {
		name, blocked string
	}{
		{name: "the Jira file", blocked: "jira-token"},
		{name: "the GitHub file", blocked: "github-token"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			b, clock := newJiraBench(t, "wait-for-cancel")
			masker := &mailbox.Masker{}
			b.supervisor.Masker = masker
			soon, later := clock.read().Add(15*time.Minute), clock.read().Add(time.Hour)
			taskID := b.server.QueueAgentTask("Review it", "research", testAgentID,
				logins(fakeGitHub(fakeGitHubToken, soon), fakeJira(firstJiraToken, soon)))
			b.start()
			folder := filepath.Dir(b.jiraTokenPath(taskID))
			blocked := filepath.Join(folder, tc.blocked)
			if err := os.Remove(blocked); err != nil {
				t.Fatal(err)
			}
			if err := os.MkdirAll(filepath.Join(blocked, "in-the-way"), 0o700); err != nil {
				t.Fatal(err)
			}
			otherPath, other, unwritten := filepath.Join(folder, "github-token"), nextGitHubToken, renewedJiraToken
			if tc.blocked == "github-token" {
				otherPath, other, unwritten = filepath.Join(folder, "jira-token"), renewedJiraToken, nextGitHubToken
			}

			b.server.RotateRunCredentials(taskID, logins(fakeGitHub(nextGitHubToken, later), fakeJira(renewedJiraToken, later)))
			clock.advance(6 * time.Minute)

			waitFor(t, "the other token", func() bool { return holds(otherPath, other) })
			replacer := masker.Protect(nil)
			if got := replacer.Redact(unwritten); got != "[redacted]" {
				t.Errorf("the Masker answers %q for the token that could not be written, want [redacted]", got)
			}
		})
	}
}

func TestSupervisorKeepsAJiraTokenUntilItExpiresWhenARenewalHoldsNoLogin(t *testing.T) {
	b, clock := newJiraBench(t, "wait-for-cancel")
	expiresAt := clock.read().Add(15 * time.Minute)
	taskID := b.server.QueueAgentTask("Review it", "research", testAgentID, logins(nil, fakeJira(firstJiraToken, expiresAt)))
	stop := b.start()
	path := b.jiraTokenPath(taskID)

	b.server.RotateRunCredentials(taskID, logins(nil, &dash.JiraCredential{Reason: "app-login-expired"}))
	clock.advance(6 * time.Minute)
	waitFor(t, "two renewals with a reason", func() bool { return b.link.fetchedCredentials() >= 3 })
	if !checkHolds(t, path, firstJiraToken) {
		t.FailNow()
	}

	clock.advance(10 * time.Minute)
	waitFor(t, "the expired token file to be removed", func() bool { return absent(path) })
	b.server.RotateRunCredentials(taskID, logins(nil, fakeJira(laterJiraToken, clock.read().Add(time.Hour))))
	waitFor(t, "the later token", func() bool { return holds(path, laterJiraToken) })
	stop()

	log := b.output.String()
	for _, want := range []string{"this run has no Jira access any more", "Jira access is back"} {
		if got := strings.Count(log, "task "+taskID+": "+want+"\n"); got != 1 {
			t.Errorf("log %q says %q %d times, want once", log, want, got)
		}
	}
	for _, unwanted := range []string{firstJiraToken, laterJiraToken} {
		if strings.Contains(log, unwanted) {
			t.Errorf("log = %q, want no %q", log, unwanted)
		}
	}
}

func TestSupervisorGivesNoJiraLoginToARunThatStartedWithout(t *testing.T) {
	b, clock := newJiraBench(t, "wait-for-cancel")
	soon, later := clock.read().Add(15*time.Minute), clock.read().Add(time.Hour)
	taskID := b.server.QueueAgentTask("Review it", "research", testAgentID,
		logins(fakeGitHub(fakeGitHubToken, soon), &dash.JiraCredential{Reason: "app-removed"}))
	stop := b.start()
	jiraPath := b.jiraTokenPath(taskID)
	githubPath := filepath.Join(filepath.Dir(jiraPath), "github-token")

	b.server.RotateRunCredentials(taskID, logins(fakeGitHub(nextGitHubToken, later), fakeJira(laterJiraToken, later)))
	clock.advance(6 * time.Minute)
	waitFor(t, "the renewed GitHub token", func() bool { return holds(githubPath, nextGitHubToken) })
	stop()

	if !absent(jiraPath) {
		t.Errorf("Stat(%q) found a Jira file, want none", jiraPath)
	}
	want := "task " + taskID + ": this run has no Jira access: app-removed\n"
	if log := b.output.String(); strings.Count(log, want) != 1 {
		t.Errorf("log = %q, want it to say %q once", log, want)
	}
}

func TestSupervisorGivesAHostRunnerNoAtlassianLoginOfTheDaemons(t *testing.T) {
	cases := []struct {
		name string
		jira *dash.JiraCredential
		want []string
	}{
		{name: "a run with no login of its own"},
		{
			name: "a run with its own login", jira: fakeJira(firstJiraToken, time.Now().Add(time.Hour)),
			want: []string{"JIRA_CLOUD_ID=" + jiraCloudID, "JIRA_HOST=acme.atlassian.net", "JIRA_REPORTER_ACCOUNT_ID=712020:abc"},
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			b, _ := newJiraBench(t, "done")
			inheritCredentials(b)
			taskID := b.server.QueueAgentTask("Review it", "research", testAgentID, logins(nil, tc.jira))
			b.start()
			b.waitForResult()

			env, _ := b.runnerFiles(taskID)
			var got []string
			for name, value := range env {
				atlassian := strings.HasPrefix(name, "JIRA_") || strings.HasPrefix(name, "ATLASSIAN_") || strings.HasPrefix(name, "CONFLUENCE_")
				if atlassian && name != "JIRA_OAUTH_TOKEN_FILE" {
					got = append(got, name+"="+value)
				}
			}
			slices.Sort(got)
			if diff := cmp.Diff(tc.want, got); diff != "" {
				t.Errorf("Atlassian variables besides the token file (-want +got):\n%s", diff)
			}
			if path := env["JIRA_OAUTH_TOKEN_FILE"]; !strings.HasPrefix(path, filepath.Join(b.agentic, ".tasks", taskID+"-")) {
				t.Errorf("JIRA_OAUTH_TOKEN_FILE = %q, want the run's own", path)
			}
		})
	}
}

func TestSupervisorMasksTheFirstAndARenewedJiraToken(t *testing.T) {
	b, clock := newJiraBench(t, "leak-jira")
	b.supervisor.Masker = &mailbox.Masker{}
	soon, later := clock.read().Add(15*time.Minute), clock.read().Add(time.Hour)
	chat := b.server.QueueAgentTask("What do you hold?", "chat", testAgentID, logins(nil, fakeJira(firstJiraToken, soon)))
	b.start()
	b.runnerFiles(chat)

	b.server.RotateRunCredentials(chat, logins(nil, fakeJira(renewedJiraToken, later)))
	clock.advance(6 * time.Minute)
	got := b.waitForResult().Payload

	const masked = "[redacted] and [redacted]"
	if got.Answer == nil || *got.Answer != "they are "+masked {
		t.Errorf("result = %+v, want the answer %q", got, "they are "+masked)
	}
	waitForTranscript(t, b, chat, 2)
	var transcript []string
	for _, stored := range b.server.ChatTranscript(chat) {
		transcript = append(transcript, stored.Text)
	}
	if text := strings.Join(transcript, "\n"); !strings.Contains(text, "I hold "+masked) ||
		strings.Contains(text, firstJiraToken) || strings.Contains(text, renewedJiraToken) {
		t.Errorf("transcript = %q, want both tokens masked", text)
	}
	raw, err := os.ReadFile(filepath.Join(b.stateRoots(chat).MailboxRoot(), "session-1", "outbox", "q-1.json"))
	if err != nil {
		t.Fatal(err)
	}
	if want := "echo " + masked; !strings.Contains(string(raw), want) {
		t.Errorf("waiting question = %s, want it to hold %q", raw, want)
	}
}

func TestSupervisorRemovesBothTokenFilesWhenCredentialsAreRevoked(t *testing.T) {
	b, clock := newJiraBench(t, "ignore-cancel")
	b.supervisor.CancelGrace = 2 * time.Second
	later := clock.read().Add(time.Hour)
	taskID := b.server.QueueAgentTask("Review it", "research", testAgentID,
		logins(fakeGitHub(fakeGitHubToken, later), fakeJira(firstJiraToken, later)))
	b.start()
	jiraPath := b.jiraTokenPath(taskID)
	githubPath := filepath.Join(filepath.Dir(jiraPath), "github-token")

	b.server.RevokeTaskCredentials(taskID)
	waitFor(t, "both token files to be removed", func() bool { return absent(jiraPath) && absent(githubPath) })
	if absent(filepath.Dir(jiraPath)) {
		t.Error("the run's folder is gone too, want the files removed while the runner still runs")
	}

	b.wantRevoked(b.waitForResult().Payload)
}

func TestSupervisorWritesAFlightRulesConfigForARunWithAJiraLogin(t *testing.T) {
	full := fakeJira(firstJiraToken, time.Now().Add(time.Hour))
	full.DiscoveryProject = "IDEA"
	bare := fakeJira(firstJiraToken, time.Now().Add(time.Hour))
	bare.Project, bare.Repository = "", ""
	const head = "tracker: jira\njiraHost: \"acme.atlassian.net\"\njiraCloudId: \"" + jiraCloudID + "\"\n"

	withRules := "/tools/node" + string(os.PathListSeparator) + "/rules/bin" + string(os.PathListSeparator) + "/usr/bin"
	cases := []struct {
		name          string
		queue         func(b *bench) string
		noFlightRules bool
		want          string
		wantPath      string
	}{
		{
			name: "a mission",
			queue: func(b *bench) string {
				credentials := personalCredentials()
				credentials.Jira = full
				return b.server.QueuePersonalMission("Run the epic.", epicMission(3), credentials)
			},
			want:     "---\nmaxTicketsInFlight: 3\n" + head + "jiraProject: \"ABC\"\njpdProject: \"IDEA\"\nrepo: \"acme/widgets\"\n---\n",
			wantPath: withRules,
		},
		{
			name: "a preparation chat",
			queue: func(b *bench) string {
				return b.server.QueueAgentTask("Prepare it", "chat", testAgentID, logins(nil, bare))
			},
			want:     "---\n" + head + "---\n",
			wantPath: withRules,
		},
		{
			name: "a chat on a bench with no flight-rules",
			queue: func(b *bench) string {
				return b.server.QueueAgentTask("Prepare it", "chat", testAgentID, logins(nil, bare))
			},
			noFlightRules: true,
			want:          "---\n" + head + "---\n",
			wantPath:      "/tools/node" + string(os.PathListSeparator) + "/usr/bin",
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			b, _ := newJiraBench(t, "done")
			b.server.SetCapacity(4)
			if tc.noFlightRules {
				environment := b.supervisor.Env.(staticEnv).environment
				environment.FlightRulesPath = ""
				b.supervisor.Env = staticEnv{environment}
			}
			taskID := tc.queue(b)
			b.start()
			b.waitForResult()

			_, env := runnerSaw(t, b, taskID)
			got := []string{env["CONFIG_CONTENT"], env["CONFIG_MODE"], env["PATH"]}
			if diff := cmp.Diff([]string{tc.want, "600", tc.wantPath}, got); diff != "" {
				t.Errorf("config, its mode and PATH (-want +got):\n%s", diff)
			}
			waitFor(t, "the config to be removed", func() bool { return absent(filepath.Dir(env["FLIGHT_RULES_CONFIG"])) })
		})
	}
}

func TestBoxedRunnerIsGivenItsJiraLogin(t *testing.T) {
	b := newContainerBench(t, untilCancelled)
	b.supervisor.Env = staticEnv{tasks.Environment{AgenticStateDir: b.agentic, DashStateDir: t.TempDir()}}
	credentials := personalCredentials()
	credentials.GitHub = nil
	credentials.Jira = fakeJira(firstJiraToken, time.Now().Add(time.Hour))
	credentials.Work = dash.WorkAgent
	credentials.Name, credentials.Plugins = "Reviewer", nil
	taskID := b.server.QueueAgentTask("Prepare it", "chat", testAgentID, credentials)
	b.start()
	waitFor(t, "the runner's start line", func() bool { return b.startLine() != nil })

	runner := b.engine.runner(t)
	values := map[string]string{}
	for _, entry := range runner.Env {
		name, value, _ := strings.Cut(entry, "=")
		values[name] = value
		if strings.Contains(value, firstJiraToken) {
			t.Errorf("%s holds the Jira token", name)
		}
	}
	want := map[string]string{
		"JIRA_OAUTH_TOKEN_FILE":    "/run/dash/token/jira-token",
		"JIRA_CLOUD_ID":            jiraCloudID,
		"JIRA_HOST":                "acme.atlassian.net",
		"JIRA_REPORTER_ACCOUNT_ID": "712020:abc",
		"FLIGHT_RULES_CONFIG":      "/run/dash/mission/flight-rules.local.md",
	}
	got := map[string]string{}
	for name := range want {
		got[name] = values[name]
	}
	if diff := cmp.Diff(want, got); diff != "" {
		t.Errorf("container variables (-want +got):\n%s", diff)
	}
	mounted := map[string]string{}
	for _, mount := range runner.Mounts {
		mounted[mount.Target] = mount.Source
	}
	checkHolds(t, filepath.Join(mounted["/run/dash/token"], "jira-token"), firstJiraToken)
	config, err := os.ReadFile(filepath.Join(mounted["/run/dash/mission"], "flight-rules.local.md"))
	if err != nil || !strings.Contains(string(config), "tracker: jira\n") {
		t.Errorf("mounted config = %q, %v; want one naming Jira", config, err)
	}
	wantPlugins := map[string]any{"pluginPaths": []any{"/opt/dash/plugins/dash-heartbeats", "/opt/dash/plugins/flight-rules"}}
	boxed, _ := b.startLine()["boxed"].(map[string]any)
	delete(boxed, "gitAuthor")
	if diff := cmp.Diff(wantPlugins, boxed); diff != "" {
		t.Errorf("start line boxed (-want +got):\n%s", diff)
	}
	b.server.RequestTaskCancel(taskID)
	b.waitForResult()
}
