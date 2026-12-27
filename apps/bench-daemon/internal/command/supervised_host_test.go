package command

import (
	"context"
	"os"
	"path/filepath"
	"testing"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

type fixedHost struct{ info standards.BenchInfoV1Payload }

func (h fixedHost) Info(context.Context) (standards.BenchInfoV1Payload, error) {
	return h.info, nil
}

func TestSupervisedHostWithoutASupervisorLeavesTheHostsTasksFieldAlone(t *testing.T) {
	reason := "Node is missing"
	want := standards.BenchInfoV1Payload{Tasks: &standards.BenchInfoV1PayloadTasks{Ready: false, Reason: &reason}}

	got, err := supervisedHost{host: fixedHost{info: want}}.Info(t.Context())

	if err != nil {
		t.Fatalf("Info() failed: %v", err)
	}
	if diff := cmp.Diff(want, got); diff != "" {
		t.Errorf("Info() with no supervisor (-want +got):\n%s", diff)
	}
}

func TestSupervisedHostWithoutASupervisorReportsWhyTheBuildRunsNoTasks(t *testing.T) {
	off := "tasks are off: this daemon build has no embedded runner"
	want := standards.BenchInfoV1Payload{Tasks: &standards.BenchInfoV1PayloadTasks{Ready: false, Reason: &off}}

	got, err := supervisedHost{host: fixedHost{info: standards.BenchInfoV1Payload{}}, off: off}.Info(t.Context())

	if err != nil {
		t.Fatalf("Info() failed: %v", err)
	}
	if diff := cmp.Diff(want, got); diff != "" {
		t.Errorf("Info() with tasks off (-want +got):\n%s", diff)
	}
}

func TestSupervisedHostNeverSaysABenchRunsPersonalTasksWhenItDoesNot(t *testing.T) {
	cases := []struct {
		name string
		host supervisedHost
		want bool
	}{
		{"no supervisor", supervisedHost{}, false},
		{"a build that runs no tasks", supervisedHost{off: "tasks are off"}, false},
		{"a supervisor with a reason", supervisedHost{supervisor: blockedSupervisor()}, false},
		{"a supervisor whose git is too old", supervisedHost{supervisor: oldGitSupervisor(t)}, false},
		{"a supervisor with none", supervisedHost{supervisor: &tasks.Supervisor{}}, true},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			info := standards.BenchInfoV1Payload{Tasks: &standards.BenchInfoV1PayloadTasks{Ready: true, Personal: new(true)}}
			tc.host.host = fixedHost{info: info}

			got, err := tc.host.Info(t.Context())

			if err != nil {
				t.Fatalf("Info() failed: %v", err)
			}
			if got.Tasks.Personal == nil || *got.Tasks.Personal != tc.want {
				t.Errorf("Info() tasks.personal = %v, want %v", got.Tasks.Personal, tc.want)
			}
			if !*info.Tasks.Personal {
				t.Error("Info() changed the host's own tasks field")
			}
		})
	}
}

type blockingSettings struct{}

func (blockingSettings) Blocker(context.Context) (string, bool) { return "the settings block", true }

func blockedSupervisor() *tasks.Supervisor {
	return &tasks.Supervisor{ClaudeSettings: blockingSettings{}}
}

type toolDirEnvironment string

func (e toolDirEnvironment) Environment(context.Context) (tasks.Environment, error) {
	return tasks.Environment{ToolDirs: []string{string(e)}}, nil
}

func oldGitSupervisor(t *testing.T) *tasks.Supervisor {
	t.Helper()

	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "git"), []byte("#!/bin/sh\necho git version 2.30.0\n"), 0o700); err != nil {
		t.Fatal(err)
	}
	return &tasks.Supervisor{GitVersion: &tasks.GitCheck{Env: toolDirEnvironment(dir)}}
}
