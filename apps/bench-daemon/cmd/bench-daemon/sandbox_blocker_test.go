package main

import (
	"context"
	"os/user"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/toolchain"
)

type noRuntime struct{}

func (noRuntime) Blocker(context.Context) (string, bool) { return "no runtime", true }

func TestSandboxBlockerIsOnlyHeededWhenARuntimeIsRequired(t *testing.T) {
	if got := sandboxBlocker(true, noRuntime{}); got != (noRuntime{}) {
		t.Errorf("sandboxBlocker(true) = %v, want the check", got)
	}
	if got := sandboxBlocker(false, noRuntime{}); got != nil {
		t.Errorf("sandboxBlocker(false) = %v, want nil", got)
	}
}

func TestAsShippedABenchWithNoRuntimeTakesNoTasks(t *testing.T) {
	if got := sandboxBlocker(tasks.SandboxRequired, noRuntime{}); got != (noRuntime{}) {
		t.Errorf("sandboxBlocker(SandboxRequired) = %v, so a bench with no runtime would take tasks", got)
	}
}

func TestRunsAsRootAsksWhoTheDaemonIsFor(t *testing.T) {
	root, person := &user.User{Uid: "0"}, &user.User{Uid: "501"}
	cases := []struct {
		name    string
		euid    int
		args    []string
		account *user.User
		want    bool
	}{
		{"a daemon of a person", 501, []string{"run"}, person, false},
		{"a daemon run as root", 0, []string{"run"}, root, true},
		{"a daemon run under sudo", 0, []string{"run"}, person, true},
		{"status of a root install", 0, []string{"status"}, root, true},
		{"status under sudo of a person's", 0, []string{"status"}, person, false},
	}
	for _, test := range cases {
		t.Run(test.name, func(t *testing.T) {
			if got := runsAsRoot(test.euid, test.args, test.account); got != test.want {
				t.Errorf("runsAsRoot(%d, %v, %v) = %t, want %t", test.euid, test.args, test.account.Uid, got, test.want)
			}
		})
	}
}

func TestOnlyTheRunningDaemonTestsTheFolders(t *testing.T) {
	shared := []sandbox.SharedFolder{{MakeTestFolder: sandbox.FolderIn(t.TempDir(), 0o700)}}
	for command, tests := range map[string]bool{"run": true, "status": false, "install": false} {
		t.Run(command, func(t *testing.T) {
			stacks := &sandbox.Builder{}

			check := toolchain.SandboxCheck{}

			_, testing := setBenchFolders([]string{command}, &check, stacks, shared)

			_, recorded := check.Folders.(sandbox.RecordedFolders)
			if recorded == tests || (len(stacks.Folders) > 0) != tests || testing != tests {
				t.Errorf("setBenchFolders(%s) checks %T with %d folders to test and testing %t, want testing %t",
					command, check.Folders, len(stacks.Folders), testing, tests)
			}
		})
	}
}
