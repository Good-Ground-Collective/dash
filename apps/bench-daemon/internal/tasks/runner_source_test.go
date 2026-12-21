package tasks_test

import (
	"errors"
	"os"
	"path/filepath"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
)

type fixedNode struct {
	path string
	err  error
}

func (n fixedNode) Node() (string, error) { return n.path, n.err }

func TestRunnerFromEnvironmentNeedsAnAbsolutePath(t *testing.T) {
	script := filepath.Join(t.TempDir(), "runner.mjs")
	cases := []struct {
		name  string
		value string
		want  bool
	}{
		{name: "unset", value: ""},
		{name: "relative", value: "runner.mjs"},
		{name: "absolute", value: script, want: true},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			getenv := func(name string) string {
				if name == tasks.RunnerVariable {
					return tc.value
				}
				return ""
			}

			runner, got := tasks.RunnerFromEnvironment(getenv, fixedNode{path: "/tools/node"})

			if got != tc.want {
				t.Errorf("RunnerFromEnvironment(%q) = %v, want %v", tc.value, got, tc.want)
			}
			if got && runner.Script != tc.value {
				t.Errorf("RunnerFromEnvironment(%q).Script = %q, want it kept", tc.value, runner.Script)
			}
		})
	}
}

func TestFileRunnerAnswersNodeAndTheScriptWhileTheScriptExists(t *testing.T) {
	script := filepath.Join(t.TempDir(), "runner.mjs")
	runner := tasks.FileRunner{Script: script, Tools: fixedNode{path: "/tools/node"}}

	if _, _, err := runner.Command(t.Context()); err == nil {
		t.Error("Command() with no script file = nil error, want one")
	}

	if err := os.WriteFile(script, []byte("export {}\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	node, gotScript, err := runner.Command(t.Context())
	if err != nil || node != "/tools/node" || gotScript != script {
		t.Errorf("Command() = %q, %q, %v, want /tools/node, %q", node, gotScript, err, script)
	}

	missing := tasks.FileRunner{Script: script, Tools: fixedNode{err: errors.New("node is missing")}}
	if _, _, err := missing.Command(t.Context()); err == nil {
		t.Error("Command() with no node = nil error, want one")
	}
}
