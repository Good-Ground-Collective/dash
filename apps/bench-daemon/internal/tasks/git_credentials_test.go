package tasks

import (
	"crypto/rand"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
)

// benchGit is a bench whose git config names a user, and credential helpers and
// an askpass program of the bench's own, which record that they were called.
type benchGit struct {
	t      *testing.T
	home   string
	called string
	folder runFolder
}

func newBenchGit(t *testing.T) benchGit {
	t.Helper()

	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git is not installed")
	}
	home := t.TempDir()
	b := benchGit{t: t, home: home, called: filepath.Join(home, "called")}
	config := "[user]\n\tname = Bench Owner\n\temail = owner@example.test\n" +
		b.askPassConfig() +
		"[credential]\n\thelper = " + b.benchHelper("global") + "\n" +
		"[credential \"https://github.com\"]\n\thelper = " + b.benchHelper("scoped") + "\n"
	b.write(filepath.Join(home, ".gitconfig"), config)

	stateDir := newStateDir(t)
	folder, err := newRunFolder(hostRunFolders(stateDir), "task-1", rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	if err := folder.Make(); err != nil {
		t.Fatal(err)
	}
	b.folder = folder
	return b
}

// askPassConfig writes the bench's askpass program and answers the config that
// names it.
func (b benchGit) askPassConfig() string {
	b.t.Helper()

	program := filepath.Join(b.home, "askpass")
	b.write(program, "#!/bin/sh\necho askpass >> '"+b.called+"'\necho bench-login\n")
	if err := os.Chmod(program, 0o700); err != nil {
		b.t.Fatal(err)
	}
	return "[core]\n\taskPass = " + program + "\n"
}

// benchHelper is a git config value for a helper that records its call and
// answers a login of the bench's own.
func (b benchGit) benchHelper(name string) string {
	return `"!f() { echo ` + name + ` $1 >> '` + b.called + `'; echo username=bench; echo password=bench-login; }; f"`
}

func (b benchGit) write(path, content string) {
	b.t.Helper()

	if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
		b.t.Fatal(err)
	}
}

// inherited is the daemon's environment, holding nothing of this machine's but
// its PATH.
func (b benchGit) inherited() []string {
	return []string{
		"PATH=" + os.Getenv("PATH"),
		"HOME=" + b.home,
		"XDG_CONFIG_HOME=" + filepath.Join(b.home, ".config"),
		"GIT_CONFIG_NOSYSTEM=1",
		"GIT_TERMINAL_PROMPT=0",
	}
}

// runEnvironment is the environment the daemon gives a runner, with the GitHub
// token in the run's token file when github is not nil.
func (b benchGit) runEnvironment(daemon []string, github *dash.GitHubCredential) []string {
	b.t.Helper()

	if github != nil {
		if err := b.folder.WriteToken(tokenFileName, github.Token); err != nil {
			b.t.Fatal(err)
		}
	}
	supervisor := &Supervisor{Environ: func() []string { return daemon }}
	identity := &runIdentity{work: dash.WorkPersonal, credentials: dash.RunCredentials{GitHub: github}, folder: b.folder}
	return supervisor.runnerEnvironment(Environment{}, "task-1", identity, nil)
}

// git runs git as a runner would, and answers what it printed and its error.
func (b benchGit) git(env []string, input string, args ...string) (string, error) {
	command := exec.Command("git", args...)
	command.Dir, command.Env, command.Stdin = b.home, env, strings.NewReader(input)
	output, err := command.Output()
	return string(output), err
}

func (b benchGit) wantNoBenchHelper() {
	b.t.Helper()

	if calls, err := os.ReadFile(b.called); err == nil {
		b.t.Errorf("the bench's credential programs were called: %q, want none", calls)
	}
}

func githubRequest(host string) string { return "protocol=https\nhost=" + host + "\n\n" }

func TestTheBenchesCredentialHelpersAnswerWithoutTheRunsEnvironment(t *testing.T) {
	b := newBenchGit(t)

	got, err := b.git(b.inherited(), githubRequest("github.com"), "credential", "fill")

	if err != nil || !strings.Contains(got, "password=bench-login") {
		t.Fatalf("git credential fill with the bench's environment = %q, %v; want the bench's login, or the tests below prove nothing", got, err)
	}
}

func TestARunsGitNeverAsksTheBenchesAskPassProgram(t *testing.T) {
	b := newBenchGit(t)
	b.write(filepath.Join(b.home, ".gitconfig"), b.askPassConfig())
	got, err := b.git(b.inherited(), githubRequest("github.com"), "credential", "fill")
	if calls, readErr := os.ReadFile(b.called); err != nil || readErr != nil || !strings.Contains(got, "password=bench-login") {
		t.Fatalf("git credential fill with the bench's environment = %q, %v, calls %q; want its askpass program asked, or the rest proves nothing", got, err, calls)
	}
	if err := os.Remove(b.called); err != nil {
		t.Fatal(err)
	}

	for _, github := range []*dash.GitHubCredential{nil, {Token: "first-fake-token"}} {
		env := b.runEnvironment(b.inherited(), github)
		if err := b.folder.RemoveToken(tokenFileName); err != nil {
			t.Fatal(err)
		}
		for _, host := range []string{"github.com", "example.test"} {
			if got, err := b.git(env, githubRequest(host), "credential", "fill"); err == nil {
				t.Errorf("git credential fill for %s with GitHub %v = %q, want no login", host, github != nil, got)
			}
		}
	}

	b.wantNoBenchHelper()
}

func TestARunsGitNeverAsksTheBenchesCredentialHelpers(t *testing.T) {
	cases := []struct {
		name   string
		github *dash.GitHubCredential
	}{
		{"with a GitHub token", &dash.GitHubCredential{Token: "first-fake-token"}},
		{"without one", nil},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			b := newBenchGit(t)
			env := b.runEnvironment(b.inherited(), tc.github)

			for _, host := range []string{"github.com", "example.test"} {
				got, _ := b.git(env, githubRequest(host), "credential", "fill")
				if strings.Contains(got, "bench-login") {
					t.Errorf("git credential fill for %s = %q, want no login of the bench", host, got)
				}
				if host != "github.com" && strings.Contains(got, "first-fake-token") {
					t.Errorf("git credential fill for %s = %q, want no token of the run", host, got)
				}
			}

			b.wantNoBenchHelper()
			for key, want := range map[string]string{"user.name": "Bench Owner\n", "user.email": "owner@example.test\n"} {
				if got, err := b.git(env, "", "config", key); err != nil || got != want {
					t.Errorf("git config %s = %q, %v; want %q", key, got, err, want)
				}
			}
		})
	}
}

func TestARunsGitIgnoresSettingsThatPutAHelperBack(t *testing.T) {
	b := newBenchGit(t)
	daemon := append(b.inherited(),
		"GIT_CONFIG_PARAMETERS='credential.helper'='!echo password=bench-login'",
		"GIT_ASKPASS=/bin/echo", "SSH_ASKPASS=/bin/echo",
	)

	got, err := b.git(b.runEnvironment(daemon, nil), githubRequest("github.com"), "credential", "fill")

	if err == nil {
		t.Errorf("git credential fill with no GitHub = %q, want it to find no login", got)
	}
	b.wantNoBenchHelper()
}

func TestARunsGitReadsTheTokenFileEachTime(t *testing.T) {
	b := newBenchGit(t)
	env := b.runEnvironment(b.inherited(), &dash.GitHubCredential{Token: "first-fake-token"})

	for _, token := range []string{"first-fake-token", "second-fake-token"} {
		if err := b.folder.WriteToken(tokenFileName, token); err != nil {
			t.Fatal(err)
		}
		got, err := b.git(env, githubRequest("github.com"), "credential", "fill")
		if err != nil || !strings.Contains(got, "username=x-access-token\npassword="+token+"\n") {
			t.Errorf("git credential fill = %q, %v; want x-access-token with %s", got, err, token)
		}
	}
	b.wantNoBenchHelper()
}

func TestARunsGitAnswersNothingOnceTheTokenIsGone(t *testing.T) {
	cases := []struct {
		name   string
		remove func(folder runFolder) error
	}{
		{"a missing file", func(folder runFolder) error { return folder.RemoveToken(tokenFileName) }},
		{"an empty file", func(folder runFolder) error { return folder.WriteToken(tokenFileName, "") }},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			b := newBenchGit(t)
			env := b.runEnvironment(b.inherited(), &dash.GitHubCredential{Token: "first-fake-token"})
			if err := tc.remove(b.folder); err != nil {
				t.Fatal(err)
			}

			got, err := b.git(env, githubRequest("github.com"), "credential", "fill")

			if err == nil || strings.Contains(got, "password=") {
				t.Errorf("git credential fill = %q, %v; want no login", got, err)
			}
			b.wantNoBenchHelper()
		})
	}
}

func TestARunsGitKeepsAndForgetsNothing(t *testing.T) {
	b := newBenchGit(t)
	env := b.runEnvironment(b.inherited(), &dash.GitHubCredential{Token: "first-fake-token"})
	credential := "protocol=https\nhost=github.com\nusername=x-access-token\npassword=first-fake-token\n\n"

	for _, operation := range []string{"approve", "reject"} {
		if got, err := b.git(env, credential, "credential", operation); err != nil || got != "" {
			t.Errorf("git credential %s = %q, %v; want nothing and no error", operation, got, err)
		}
	}

	b.wantNoBenchHelper()
	got, err := b.git(env, githubRequest("github.com"), "credential", "fill")
	if err != nil || !strings.Contains(got, "password=first-fake-token\n") {
		t.Errorf("git credential fill after reject = %q, %v; want the token still", got, err)
	}
}
