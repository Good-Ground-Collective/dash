package tasks_test

import (
	"encoding/json"
	"errors"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const (
	benchClaudeLogin = "planted-bench-claude-login"
	benchAPIKey      = "planted-bench-api-key"
	benchGHToken     = "planted-bench-gh-token"
	benchGitHubToken = "planted-bench-github-token"
	benchSavedLogin  = "planted-bench-saved-login"
)

// benchLogins are the logins a bench has of its own: in the daemon's
// environment, in its Claude and gh config folders and in its git config.
type benchLogins struct {
	home         string
	ghConfig     string
	claudeConfig string
	// called is written by the bench's git credential programs when asked.
	called string
}

func plantBenchLogins(t *testing.T) benchLogins {
	t.Helper()

	home := t.TempDir()
	l := benchLogins{
		home:         home,
		ghConfig:     filepath.Join(home, ".config", "gh"),
		claudeConfig: filepath.Join(home, ".claude"),
		called:       filepath.Join(home, "called"),
	}
	askPass := filepath.Join(home, "askpass")
	helper := `"!f() { echo helper $1 >> '` + l.called + `'; echo username=bench; echo password=` + benchSavedLogin + `; }; f"`
	files := map[string]string{
		filepath.Join(l.ghConfig, "hosts.yml"):             "github.com:\n  oauth_token: " + benchSavedLogin + "\n",
		filepath.Join(l.claudeConfig, ".credentials.json"): `{"claudeAiOauth":{"accessToken":"` + benchSavedLogin + `"}}`,
		askPass: "#!/bin/sh\necho askpass >> '" + l.called + "'\necho " + benchSavedLogin + "\n",
		filepath.Join(home, ".gitconfig"): "[core]\n\taskPass = " + askPass + "\n" +
			"[credential]\n\thelper = " + helper + "\n" +
			"[credential \"https://github.com\"]\n\thelper = " + helper + "\n",
	}
	for path, content := range files {
		if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(content), 0o700); err != nil {
			t.Fatal(err)
		}
	}
	return l
}

// planted are the values of the daemon's own variables that no runner may hold.
func (l benchLogins) planted() map[string]string {
	return map[string]string{
		"CLAUDE_CODE_OAUTH_TOKEN": benchClaudeLogin,
		"ANTHROPIC_API_KEY":       benchAPIKey,
		"GH_TOKEN":                benchGHToken,
		"GITHUB_TOKEN":            benchGitHubToken,
		"GH_CONFIG_DIR":           l.ghConfig,
	}
}

// gitEnvironment is what keeps git to the bench's planted home.
func (l benchLogins) gitEnvironment() []string {
	return []string{
		"PATH=" + os.Getenv("PATH"),
		"HOME=" + l.home,
		"XDG_CONFIG_HOME=" + filepath.Join(l.home, ".config"),
		"GIT_CONFIG_NOSYSTEM=1",
		"GIT_TERMINAL_PROMPT=0",
	}
}

// environment is the daemon's whole environment, holding nothing of this
// machine's but its PATH. Every other credential variable is set too, so that
// none of those which outrank a run's token goes untried.
func (l benchLogins) environment(out string) []string {
	planted := l.planted()
	env := append(l.gitEnvironment(),
		helperVariable+"=1", outputVariable+"="+out, wholeEnvironmentVariable+"=1",
		"CLAUDE_CONFIG_DIR="+l.claudeConfig,
	)
	for _, name := range credentialVariables {
		if _, named := planted[name]; !named {
			env = append(env, name+"=inherited")
		}
	}
	for name, value := range planted {
		env = append(env, name+"="+value)
	}
	return env
}

// askGit asks git for the login to host, as a program in env would.
func (l benchLogins) askGit(env []string, host string) (string, error) {
	command := exec.Command("git", "credential", "fill")
	command.Dir, command.Env, command.Stdin = l.home, env, strings.NewReader("protocol=https\nhost="+host+"\n\n")
	output, err := command.Output()
	return string(output), err
}

// wantAnswering fails unless git finds the bench's own login in the bench's
// environment, without which finding none in a run's would prove nothing.
func (l benchLogins) wantAnswering(t *testing.T) {
	t.Helper()

	got, err := l.askGit(l.gitEnvironment(), "github.com")
	if err != nil || !strings.Contains(got, "password="+benchSavedLogin) {
		t.Fatalf("git credential fill with the bench's environment = %q, %v; want the bench's login", got, err)
	}
	if err := os.Remove(l.called); err != nil {
		t.Fatalf("the bench's credential helper left no record of its call: %v", err)
	}
}

// wantOwnLoginsOnly checks what the running runner of the task was started
// with: the served credentials and no login of the bench, by its environment or
// by what git answers in it.
func (b *bench) wantOwnLoginsOnly(logins benchLogins, taskID string, served dash.RunCredentials) {
	b.t.Helper()

	env, _ := b.runnerFiles(taskID)
	if diff := cmp.Diff(b.wantedVariables(taskID, served), credentialsIn(env)); diff != "" {
		b.t.Errorf("runner credentials differ (-want +got):\n%s", diff)
	}

	var whole []string
	if err := json.Unmarshal([]byte(b.file("environ-"+taskID+".json")), &whole); err != nil {
		b.t.Fatalf("decode the whole environment: %v", err)
	}
	for _, entry := range whole {
		for name, value := range logins.planted() {
			if strings.Contains(entry, value) {
				b.t.Errorf("runner environment holds %q, want nothing of the bench's %s", entry, name)
			}
		}
	}

	for _, host := range []string{"github.com", "example.test"} {
		got, err := logins.askGit(whole, host)
		switch {
		case served.GitHub != nil && host == "github.com":
			if err != nil || !strings.Contains(got, "password="+served.GitHub.Token+"\n") {
				b.t.Errorf("git credential fill for %s = %q, %v; want the run's token", host, got, err)
			}
		case err == nil:
			b.t.Errorf("git credential fill for %s = %q, want no login", host, got)
		}
	}
	if calls, err := os.ReadFile(logins.called); !errors.Is(err, fs.ErrNotExist) {
		b.t.Errorf("the bench's credential programs were called: %q, %v; want none", calls, err)
	}
}

func TestNoRunFallsBackToTheBenchesLogins(t *testing.T) {
	withoutGitHub := personalCredentials()
	withoutGitHub.GitHub = nil

	cases := []struct {
		name  string
		agent bool
		// served is what Dash answers as the run's credentials, unless it
		// refuses them with refusal.
		served  dash.RunCredentials
		refusal string
		// revoked takes the credentials from the run once its runner works.
		revoked bool
	}{
		{name: "a member with no token", served: personalCredentials(), refusal: "CLAUDE_TOKEN_UNAVAILABLE"},
		{name: "an expired linked GitHub account", served: withoutGitHub},
		{name: "a token revoked mid-run", served: personalCredentials(), revoked: true},
		{name: "an agent whose credentials are refused", agent: true, served: agentCredentials(), refusal: "CLAUDE_TOKEN_UNAVAILABLE"},
		{name: "the pairer's own bench", served: personalCredentials()},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			behaviour := "done-when-released"
			switch {
			case tc.revoked:
				behaviour = "revoked-then-idle"
			case tc.refusal != "":
				behaviour = "done"
			}
			b := newBench(t, behaviour)
			if tc.revoked {
				b.supervisor.CancelGrace = 10 * time.Second
			}
			logins := plantBenchLogins(t)
			logins.wantAnswering(t)
			b.supervisor.Environ = func() []string { return logins.environment(b.out) }
			ended := b.runs()
			var taskID string
			if tc.agent {
				taskID = b.server.QueueAgentTask("Review it", "research", testAgentID, tc.served)
			} else {
				taskID = b.server.QueuePersonalTask("Why?", "research", tc.served)
			}
			if tc.refusal != "" {
				b.server.RefuseRunCredentials(tc.refusal)
			}

			stop := b.start()

			wantStarted := 0
			switch {
			case tc.refusal != "":
				got := b.waitForResult().Payload
				if got.Outcome != standards.TaskResultV1PayloadOutcomeFailed || got.Failure == nil ||
					got.Failure.Code != "credentials_unavailable" || !strings.Contains(got.Failure.Message, tc.refusal) {
					t.Errorf("result = %q %+v, want failed credentials_unavailable saying %s", got.Outcome, got.Failure, tc.refusal)
				}
			case tc.revoked:
				wantStarted = 1
				b.waitForState("running")
				b.wantOwnLoginsOnly(logins, taskID, tc.served)
				tokenPath := b.tokenPath(taskID)

				b.server.RevokeTaskCredentials(taskID)

				b.wantRevoked(b.waitForResult().Payload)
				if got := b.file("cancel-" + taskID + ".json"); !strings.Contains(got, `"reason":"credentials_revoked"`) {
					t.Errorf("cancel line = %q, want reason credentials_revoked", got)
				}
				if got := b.file("token-at-cancel-" + taskID + ".txt"); got != "no token" {
					t.Errorf("the run had %q when told to stop, want no token", got)
				}
				if _, err := os.Stat(tokenPath); !errors.Is(err, fs.ErrNotExist) {
					t.Errorf("the token file after the revocation: %v, want it gone", err)
				}
			default:
				wantStarted = 1
				b.wantOwnLoginsOnly(logins, taskID, tc.served)

				b.release(taskID)

				if got := b.waitForResult().Payload; got.Outcome != standards.TaskResultV1PayloadOutcomeDone {
					t.Errorf("result = %q %+v, want done", got.Outcome, got.Failure)
				}
			}
			ended()
			stop()
			if started := b.runner.started(); started != wantStarted {
				t.Errorf("started %d runners, want %d", started, wantStarted)
			}
		})
	}
}
