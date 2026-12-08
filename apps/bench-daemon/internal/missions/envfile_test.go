package missions_test

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/missions"
)

const (
	githubToken  = "ghp_exampleTokenValue123"
	jiraToken    = "jira_exampleTokenValue456"
	jiraEmail    = "agent@example.com"
	requiresName = "GITHUB_TOKEN environment variable is required"
)

func (b *bench) envPath() string {
	return filepath.Join(filepath.Dir(b.cwd), "bench-daemon.env")
}

func (b *bench) writeEnv(content string, mode os.FileMode) {
	b.t.Helper()

	path := b.envPath()
	if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
		b.t.Fatal(err)
	}
	if err := os.Chmod(path, mode); err != nil {
		b.t.Fatal(err)
	}
}

func (b *bench) envReporter(t *testing.T, relay *syncBuffer) *missions.Reporter {
	t.Helper()

	for _, name := range []string{"GITHUB_TOKEN", "JIRA_EMAIL", "JIRA_API_TOKEN"} {
		t.Setenv(name, "")
	}
	reporter := b.reporter(t)
	reporter.EnvFilePath = b.envPath()
	reporter.Interval = time.Millisecond
	if relay != nil {
		reporter.RelayLog = func(_ time.Time, format string, args ...any) {
			_, _ = fmt.Fprintf(relay, format+"\n", args...)
		}
	}
	return reporter
}

func (b *bench) printingWhenSet(status string, names ...string) {
	b.t.Helper()

	statusFile := filepath.Join(b.programs, "status.json")
	if err := os.WriteFile(statusFile, []byte(status), 0o644); err != nil {
		b.t.Fatal(err)
	}
	var checks strings.Builder
	for _, name := range names {
		fmt.Fprintf(&checks, "[ -n \"$%[1]s\" ] || { echo '%[1]s environment variable is required' >&2; exit 1; }\n", name)
	}
	b.installFlightRules(checks.String() + fmt.Sprintf("cat %q", statusFile))
}

func TestEnvFileValuesReachFlightRulesAndAreReloadedWithoutARestart(t *testing.T) {
	b := newBench(t)
	b.printingWhenSet(epicStatus(t, ""), "GITHUB_TOKEN")
	b.record("s1", "352", "example/widgets")
	b.working("s1")
	b.run(b.envReporter(t, nil))

	waitFor(t, "the unchanged error", func() bool { return strings.Contains(b.out.String(), requiresName) })
	settle()
	if got := len(b.server.MissionReports()); got != 0 {
		t.Fatalf("%d reports without the file, want none", got)
	}
	if got := strings.Count(b.out.String(), requiresName); got != 1 {
		t.Errorf("logged the error %d times, want once", got)
	}

	b.writeEnv("# tokens\n\nGITHUB_TOKEN="+githubToken+"\n", 0o600)
	waitFor(t, "the report", func() bool { return len(b.server.MissionReports()) >= 1 })
}

func TestEnvFileJiraCredentialsReachFlightRules(t *testing.T) {
	b := newBench(t)
	b.printingWhenSet(epicStatus(t, ""), "JIRA_EMAIL", "JIRA_API_TOKEN")
	b.record("s1", "352", "example/widgets")
	b.working("s1")
	b.writeEnv(fmt.Sprintf("JIRA_EMAIL=%s\nJIRA_API_TOKEN=\"%s\"\n", jiraEmail, jiraToken), 0o600)
	b.run(b.envReporter(t, nil))

	waitFor(t, "the report", func() bool { return len(b.server.MissionReports()) >= 1 })
}

func TestEnvFilePathFindsFlightRulesAndExpandsThePathVariable(t *testing.T) {
	b := newBench(t)
	b.installFlightRules("echo \"$PATH\" > " + filepath.Join(b.programs, "path.seen") + "\ncat " + filepath.Join(b.programs, "status.json"))
	if err := os.WriteFile(filepath.Join(b.programs, "status.json"), []byte(epicStatus(t, "")), 0o644); err != nil {
		t.Fatal(err)
	}
	b.record("s1", "352", "example/widgets")
	b.working("s1")

	reporter := b.envReporter(t, nil)
	reporter.Runner.Dirs = []string{"/usr/bin", "/bin"}
	b.run(reporter)
	settle()
	if got := len(b.runs()); got != 0 {
		t.Fatalf("ran flight-rules %d times without a PATH line, want 0", got)
	}

	b.writeEnv("PATH="+b.programs+":$PATH\n", 0o600)
	waitFor(t, "the report", func() bool { return len(b.server.MissionReports()) >= 1 })

	seen, err := os.ReadFile(filepath.Join(b.programs, "path.seen"))
	if err != nil {
		t.Fatal(err)
	}
	if got := strings.TrimSpace(string(seen)); !strings.HasPrefix(got, b.programs+":") || !strings.Contains(got, "/usr/bin") {
		t.Errorf("flight-rules saw PATH %q, want %q followed by the daemon's PATH", got, b.programs)
	}
}

func TestEnvFileIsRefusedWhenItIsNotPrivateOrNotARegularFile(t *testing.T) {
	cases := map[string]struct {
		prepare func(b *bench)
		want    string
	}{
		"group readable": {
			prepare: func(b *bench) { b.writeEnv("GITHUB_TOKEN="+githubToken+"\n", 0o640) },
			want:    "its mode is 0640, broader than 0600",
		},
		"world readable": {
			prepare: func(b *bench) { b.writeEnv("GITHUB_TOKEN="+githubToken+"\n", 0o604) },
			want:    "its mode is 0604, broader than 0600",
		},
		"executable by its owner": {
			prepare: func(b *bench) { b.writeEnv("GITHUB_TOKEN="+githubToken+"\n", 0o700) },
			want:    "its mode is 0700, broader than 0600",
		},
		"a symlink to a private file": {
			prepare: func(b *bench) {
				target := filepath.Join(b.programs, "real.env")
				if err := os.WriteFile(target, []byte("GITHUB_TOKEN="+githubToken+"\n"), 0o600); err != nil {
					t.Fatal(err)
				}
				if err := os.Symlink(target, b.envPath()); err != nil {
					t.Fatal(err)
				}
			},
			want: "it is a symlink",
		},
		"a directory": {
			prepare: func(b *bench) {
				if err := os.Mkdir(b.envPath(), 0o700); err != nil {
					t.Fatal(err)
				}
			},
			want: "it is not a regular file",
		},
		"a malformed line": {
			prepare: func(b *bench) { b.writeEnv("# ok\n"+githubToken+"\n", 0o600) },
			want:    "line 2 is not KEY=value",
		},
	}

	for name, tc := range cases {
		t.Run(name, func(t *testing.T) {
			b := newBench(t)
			b.printingWhenSet(epicStatus(t, ""), "GITHUB_TOKEN")
			b.record("s1", "352", "example/widgets")
			b.working("s1")
			tc.prepare(b)
			relay := &syncBuffer{}
			b.run(b.envReporter(t, relay))

			waitFor(t, "the refusal", func() bool { return strings.Contains(b.out.String(), tc.want) })
			settle()
			if got := len(b.server.MissionReports()); got != 0 {
				t.Errorf("%d reports with a refused file, want none", got)
			}
			if got := strings.Count(b.out.String(), "ignoring mission status environment file"); got != 1 {
				t.Errorf("logged the refusal %d times, want once:\n%s", got, b.out.String())
			}
			for _, output := range []string{b.out.String(), relay.String()} {
				if strings.Contains(output, githubToken) {
					t.Errorf("output leaks the file's value:\n%s", output)
				}
			}
		})
	}
}

func TestEnvFileRefusedForItsModeIsUsedOnceItIsTightened(t *testing.T) {
	b := newBench(t)
	b.printingWhenSet(epicStatus(t, ""), "GITHUB_TOKEN")
	b.record("s1", "352", "example/widgets")
	b.working("s1")
	b.writeEnv("GITHUB_TOKEN="+githubToken+"\n", 0o644)
	b.run(b.envReporter(t, nil))

	waitFor(t, "the refusal", func() bool { return strings.Contains(b.out.String(), "broader than 0600") })
	if err := os.Chmod(b.envPath(), 0o600); err != nil {
		t.Fatal(err)
	}
	waitFor(t, "the report", func() bool { return len(b.server.MissionReports()) >= 1 })
}

func TestEnvFileValuesNeverReachTheLogsOrMissionControl(t *testing.T) {
	cases := map[string]struct {
		status     string
		body       string
		wantMarker bool
	}{
		"stderr that echoes the environment": {
			body:       "env >&2\necho \"token is $GITHUB_TOKEN\" >&2\nexit 1",
			wantMarker: true,
		},
		"output that is not a snapshot": {
			body: "echo \"bad: $JIRA_API_TOKEN\"",
		},
		"a snapshot that carries a value": {
			status: epicStatus(t, `{"note":"`+githubToken+`"}`),
		},
	}

	for name, tc := range cases {
		t.Run(name, func(t *testing.T) {
			b := newBench(t)
			if tc.body != "" {
				b.installFlightRules(tc.body)
			} else {
				b.printing(tc.status, 0)
			}
			b.record("s1", "352", "example/widgets")
			b.working("s1")
			b.writeEnv(fmt.Sprintf("GITHUB_TOKEN=%s\nJIRA_API_TOKEN=%s\nCI=1\n", githubToken, jiraToken), 0o600)
			relay := &syncBuffer{}
			b.run(b.envReporter(t, relay))

			if tc.body != "" {
				waitFor(t, "the log", func() bool { return b.out.String() != "" })
			} else {
				waitFor(t, "the report", func() bool { return len(b.server.MissionReports()) >= 1 })
			}
			settle()

			sent, err := json.Marshal(b.server.MissionReports())
			if err != nil {
				t.Fatal(err)
			}
			everything := map[string]string{"output": b.out.String(), "relay.log": relay.String(), "reports": string(sent)}
			for where, text := range everything {
				for _, secret := range []string{githubToken, jiraToken} {
					if strings.Contains(text, secret) {
						t.Errorf("%s contains a value from the environment file: %s", where, text)
					}
				}
			}
			if tc.wantMarker && !strings.Contains(b.out.String(), "[redacted]") {
				t.Errorf("output = %q, want the values replaced with [redacted]", b.out.String())
			}
		})
	}
}

func TestEnvFileVariablesAreNotSetOnTheDaemon(t *testing.T) {
	const name = "BENCH_DAEMON_TEST_ONLY_VARIABLE"
	b := newBench(t)
	b.printingWhenSet(epicStatus(t, ""), name)
	b.record("s1", "352", "example/widgets")
	b.working("s1")
	b.writeEnv(name+"=some-value-here\n", 0o600)
	b.run(b.envReporter(t, nil))

	waitFor(t, "the report", func() bool { return len(b.server.MissionReports()) >= 1 })
	if got, ok := os.LookupEnv(name); ok {
		t.Errorf("the daemon's environment has %s=%q, want it unset", name, got)
	}
}

func TestResolveEnvFilePath(t *testing.T) {
	cases := map[string]struct {
		xdg  string
		want string
	}{
		"no XDG_CONFIG_HOME":        {want: "/home/me/.config/dash/bench-daemon.env"},
		"an absolute one":           {xdg: "/etc/cfg", want: "/etc/cfg/dash/bench-daemon.env"},
		"a relative one is ignored": {xdg: "cfg", want: "/home/me/.config/dash/bench-daemon.env"},
	}
	for name, tc := range cases {
		t.Run(name, func(t *testing.T) {
			getenv := func(key string) string {
				if key == "XDG_CONFIG_HOME" {
					return tc.xdg
				}
				return ""
			}
			if got := missions.ResolveEnvFilePath(getenv, "/home/me"); got != tc.want {
				t.Errorf("ResolveEnvFilePath(XDG_CONFIG_HOME=%q) = %q, want %q", tc.xdg, got, tc.want)
			}
		})
	}
}
