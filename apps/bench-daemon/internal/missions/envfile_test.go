package missions_test

import (
	"bytes"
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
	reporter.EnvFileOwner = os.Geteuid()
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
	for name, form := range map[string]string{"without braces": "$PATH", "with braces": "${PATH}"} {
		t.Run(name, func(t *testing.T) {
			b := newBench(t)
			seenFile := filepath.Join(b.programs, "path.seen")
			b.installFlightRules("echo \"$PATH\" > " + seenFile + ".part\nmv " + seenFile + ".part " + seenFile + "\ncat " + filepath.Join(b.programs, "status.json"))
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

			b.writeEnv("PATH="+b.programs+":"+form+"\n", 0o600)
			waitFor(t, "the report", func() bool { return len(b.server.MissionReports()) >= 1 })

			seen, err := os.ReadFile(seenFile)
			if err != nil {
				t.Fatal(err)
			}
			got := strings.TrimSpace(string(seen))
			if !strings.HasPrefix(got, b.programs+":") || !strings.Contains(got, "/usr/bin") || strings.Contains(got, "$") {
				t.Errorf("PATH=%s:%s: flight-rules saw PATH %q, want %q followed by the daemon's PATH", b.programs, form, got, b.programs)
			}
		})
	}
}

func TestEnvFileValuesAsFlightRulesSeesThem(t *testing.T) {
	cases := map[string]struct {
		content string
		want    string
	}{
		"a duplicate key takes the last value": {
			content: "GITHUB_TOKEN=first_value_here\nGITHUB_TOKEN=second_value_here\n",
			want:    "second_value_here",
		},
		"a single-quoted value is unquoted": {
			content: "GITHUB_TOKEN='quoted value here'\n",
			want:    "quoted value here",
		},
		"a double-quoted value is unquoted": {
			content: "GITHUB_TOKEN=\"quoted value here\"\n",
			want:    "quoted value here",
		},
	}

	for name, tc := range cases {
		t.Run(name, func(t *testing.T) {
			b := newBench(t)
			seenFile := filepath.Join(b.programs, "token.seen")
			b.installFlightRules("printf '%s' \"$GITHUB_TOKEN\" > " + seenFile + ".part\nmv " + seenFile + ".part " + seenFile + "\ncat " + filepath.Join(b.programs, "status.json"))
			if err := os.WriteFile(filepath.Join(b.programs, "status.json"), []byte(epicStatus(t, "")), 0o644); err != nil {
				t.Fatal(err)
			}
			b.record("s1", "352", "example/widgets")
			b.working("s1")
			b.writeEnv(tc.content, 0o600)
			b.run(b.envReporter(t, nil))

			waitFor(t, "the report", func() bool { return len(b.server.MissionReports()) >= 1 })
			seen, err := os.ReadFile(seenFile)
			if err != nil {
				t.Fatal(err)
			}
			if string(seen) != tc.want {
				t.Errorf("flight-rules saw GITHUB_TOKEN=%q for %q, want %q", seen, tc.content, tc.want)
			}
		})
	}
}

func TestEnvFileIsRefusedWhenItIsNotPrivateOrNotARegularFile(t *testing.T) {
	cases := map[string]struct {
		prepare   func(t *testing.T, b *bench)
		configure func(r *missions.Reporter)
		want      string
	}{
		"group readable": {
			prepare: func(t *testing.T, b *bench) { b.writeEnv("GITHUB_TOKEN="+githubToken+"\n", 0o640) },
			want:    "its mode is 0640, broader than 0600",
		},
		"world readable": {
			prepare: func(t *testing.T, b *bench) { b.writeEnv("GITHUB_TOKEN="+githubToken+"\n", 0o604) },
			want:    "its mode is 0604, broader than 0600",
		},
		"executable by its owner": {
			prepare: func(t *testing.T, b *bench) { b.writeEnv("GITHUB_TOKEN="+githubToken+"\n", 0o700) },
			want:    "its mode is 0700, broader than 0600",
		},
		"setuid": {
			prepare: func(t *testing.T, b *bench) { b.writeEnv("GITHUB_TOKEN="+githubToken+"\n", os.ModeSetuid|0o600) },
			want:    "its mode is 4600, broader than 0600",
		},
		"a symlink to a private file": {
			prepare: func(t *testing.T, b *bench) {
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
			prepare: func(t *testing.T, b *bench) {
				if err := os.Mkdir(b.envPath(), 0o700); err != nil {
					t.Fatal(err)
				}
			},
			want: "it is not a regular file",
		},
		"a malformed line": {
			prepare: func(t *testing.T, b *bench) { b.writeEnv("# ok\n"+githubToken+"\n", 0o600) },
			want:    "line 2 is not KEY=value",
		},
		"larger than the limit": {
			prepare: func(t *testing.T, b *bench) {
				b.writeEnv("GITHUB_TOKEN="+githubToken+"\n# "+strings.Repeat("x", 64<<10)+"\n", 0o600)
			},
			want: "it is larger than 65536 bytes",
		},
		"owned by another user": {
			prepare:   func(t *testing.T, b *bench) { b.writeEnv("GITHUB_TOKEN="+githubToken+"\n", 0o600) },
			configure: func(r *missions.Reporter) { r.EnvFileOwner = os.Geteuid() + 1 },
			want:      "it is not owned by the user running the daemon",
		},
	}

	for name, tc := range cases {
		t.Run(name, func(t *testing.T) {
			b := newBench(t)
			b.printingWhenSet(epicStatus(t, ""), "GITHUB_TOKEN")
			b.record("s1", "352", "example/widgets")
			b.working("s1")
			tc.prepare(t, b)
			relay := &syncBuffer{}
			reporter := b.envReporter(t, relay)
			if tc.configure != nil {
				tc.configure(reporter)
			}
			b.run(reporter)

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

func TestGHLoginAsFlightRulesSeesIt(t *testing.T) {
	const name = "FLIGHT_RULES_GH_LOGIN"
	cases := map[string]struct {
		daemon  *string
		content string
		want    string
	}{
		"off when nothing sets it": {
			want: "off",
		},
		"off when the file sets only other variables": {
			content: "GITHUB_TOKEN=" + githubToken + "\n",
			want:    "off",
		},
		"the file's value replaces the default": {
			content: name + "=on\n",
			want:    "on",
		},
		"off when the daemon's value is empty": {
			daemon: new(""),
			want:   "off",
		},
		"the daemon's own value is kept": {
			daemon: new("on"),
			want:   "on",
		},
		"the file's value replaces the daemon's own": {
			daemon:  new("off"),
			content: name + "=on\n",
			want:    "on",
		},
	}

	for title, tc := range cases {
		t.Run(title, func(t *testing.T) {
			t.Setenv(name, "")
			if tc.daemon == nil {
				if err := os.Unsetenv(name); err != nil {
					t.Fatal(err)
				}
			} else {
				t.Setenv(name, *tc.daemon)
			}
			b := newBench(t)
			seenFile := filepath.Join(b.programs, "login.seen")
			b.installFlightRules("printf '%s' \"$" + name + "\" > " + seenFile + ".part\nmv " + seenFile + ".part " + seenFile + "\ncat " + filepath.Join(b.programs, "status.json"))
			if err := os.WriteFile(filepath.Join(b.programs, "status.json"), []byte(epicStatus(t, "")), 0o644); err != nil {
				t.Fatal(err)
			}
			b.record("s1", "352", "example/widgets")
			b.working("s1")
			if tc.content != "" {
				b.writeEnv(tc.content, 0o600)
			}
			b.run(b.envReporter(t, nil))

			waitFor(t, "the report", func() bool { return len(b.server.MissionReports()) >= 1 })
			seen, err := os.ReadFile(seenFile)
			if err != nil {
				t.Fatal(err)
			}
			if string(seen) != tc.want {
				t.Errorf("flight-rules saw %s=%q with file %q, want %q", name, seen, tc.content, tc.want)
			}
			own, ok := os.LookupEnv(name)
			if tc.daemon == nil && ok {
				t.Errorf("the daemon's environment has %s=%q, want it unset", name, own)
			}
			if tc.daemon != nil && (!ok || own != *tc.daemon) {
				t.Errorf("the daemon's environment has %s=%q (set: %t), want %q", name, own, ok, *tc.daemon)
			}
		})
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

func TestEnvFileValuesUnderSixBytesReachTheCommandButAreNotRedacted(t *testing.T) {
	b := newBench(t)
	b.installFlightRules("echo \"ci=$CI token=$GITHUB_TOKEN\" >&2\nexit 1")
	b.record("s1", "352", "example/widgets")
	b.working("s1")
	b.writeEnv("CI=abc12\nGITHUB_TOKEN="+githubToken+"\n", 0o600)
	b.run(b.envReporter(t, nil))

	waitFor(t, "the log", func() bool { return b.out.String() != "" })
	if want := "ci=abc12 token=[redacted]"; !strings.Contains(b.out.String(), want) {
		t.Errorf("output = %q, want it to contain %q", b.out.String(), want)
	}
}

func TestEnvFileValueThatPrefixesAnotherIsReplacedWhole(t *testing.T) {
	cases := map[string]string{
		"shorter first": "SHORT_ONE=abcdef\nLONG_ONE=abcdefghij\n",
		"longer first":  "LONG_ONE=abcdefghij\nSHORT_ONE=abcdef\n",
	}
	for name, content := range cases {
		t.Run(name, func(t *testing.T) {
			b := newBench(t)
			b.installFlightRules("echo 'got abcdefghij and abcdef end' >&2\nexit 1")
			b.record("s1", "352", "example/widgets")
			b.working("s1")
			b.writeEnv(content, 0o600)
			b.run(b.envReporter(t, nil))

			waitFor(t, "the log", func() bool { return b.out.String() != "" })
			if want := "got [redacted] and [redacted] end"; !strings.Contains(b.out.String(), want) {
				t.Errorf("output for %q = %q, want it to contain %q", content, b.out.String(), want)
			}
		})
	}
}

func TestEnvFileValueIsRedactedFromSnapshotsInItsJSONEscapedForms(t *testing.T) {
	const value = `Zq9"Wk8\Xm7<Yp6>&Vn5`
	cases := map[string]bool{
		"escaped as encoding/json does":  true,
		"escaped as JSON.stringify does": false,
	}
	for name, escapeHTML := range cases {
		t.Run(name, func(t *testing.T) {
			var encoded bytes.Buffer
			encoder := json.NewEncoder(&encoded)
			encoder.SetEscapeHTML(escapeHTML)
			if err := encoder.Encode(value); err != nil {
				t.Fatal(err)
			}
			quoted := strings.TrimSuffix(encoded.String(), "\n")
			escaped := quoted[1 : len(quoted)-1]
			if escaped == value {
				t.Fatalf("%q needs escaping, got it unchanged", value)
			}

			status := strings.Replace(epicStatus(t, ""), "Mission status", escaped, 1)
			if !strings.Contains(status, escaped) {
				t.Fatalf("status %q lacks %q", status, escaped)
			}
			b := newBench(t)
			b.printing(status, 0)
			b.record("s1", "352", "example/widgets")
			b.working("s1")
			b.writeEnv("NOTE_TOKEN="+value+"\n", 0o600)
			b.run(b.envReporter(t, nil))

			waitFor(t, "the report", func() bool { return len(b.server.MissionReports()) >= 1 })
			sent, err := json.Marshal(b.server.MissionReports())
			if err != nil {
				t.Fatal(err)
			}
			if !strings.Contains(string(sent), "[redacted]") {
				t.Errorf("reports = %s, want the marker", sent)
			}
			for _, form := range []string{value, escaped} {
				for start := range len(form) - 3 {
					if fragment := form[start : start+4]; strings.Contains(string(sent), fragment) {
						t.Errorf("reports contain %q of %q: %s", fragment, form, sent)
					}
				}
			}
		})
	}
}

func TestEnvFileValueThatBreaksTheSnapshotDropsTheReportWithAFixedReason(t *testing.T) {
	const value = "12345678"
	const reason = "the snapshot could not be read once the environment file's values were redacted from it"

	tests := []struct {
		name string
		exit int
		want string
	}{
		{name: "zero exit status", exit: 0, want: reason},
		{name: "non-zero exit status", exit: 3, want: reason + " (exit status 3)"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			b := newBench(t)
			b.printing(epicStatus(t, `{"count":12345678}`), tt.exit)
			b.record("s1", "352", "example/widgets")
			b.working("s1")
			b.writeEnv("COUNT="+value+"\n", 0o600)
			relay := &syncBuffer{}
			b.run(b.envReporter(t, relay))

			waitFor(t, "the log", func() bool { return b.out.String() != "" })
			settle()

			if got := strings.Count(b.out.String(), tt.want); got != 1 {
				t.Errorf("output has %q %d times, want once: %q", tt.want, got, b.out.String())
			}
			if tt.exit == 0 && strings.Contains(b.out.String(), "exit status") {
				t.Errorf("output mentions an exit status for a zero exit: %q", b.out.String())
			}
			if reports := b.server.MissionReports(); len(reports) != 0 {
				t.Errorf("reports = %v, want none", reports)
			}
			for where, text := range map[string]string{"output": b.out.String(), "relay.log": relay.String()} {
				if strings.Contains(text, value) || strings.Contains(text, "not a version 1") {
					t.Errorf("%s leaks the value or the parser's text: %s", where, text)
				}
			}
		})
	}
}
