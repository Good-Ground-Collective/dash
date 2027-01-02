package toolchain

import (
	"context"
	"errors"

	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const maxReasonRunes = 500

// Checker answers whether the bench can run tasks by rechecking the recorded
// tools, for status and bench.info to report.
type Checker struct {
	Store  Store
	Runner Runner

	// RunnerWith answers a Runner that searches dirs before the directories
	// Runner searches, and puts them first on the PATH of what it runs. Status
	// rechecks with it, giving the directories of the recorded tools. A nil
	// RunnerWith rechecks with Runner as it is.
	RunnerWith func(dirs []string) Runner

	// Sandbox fills bench.info's tasks.sandbox. Nil leaves the field out.
	Sandbox SandboxProbe
}

// SandboxProbe says whether the bench can run a task in a container.
type SandboxProbe interface {
	Probe(ctx context.Context) *standards.BenchInfoV1PayloadTasksSandbox
}

// Status loads the record and rechecks it. A bench with no record is not
// ready, and the reason says to run install.
func (c Checker) Status(ctx context.Context) Status {
	record, err := c.Store.Load()
	if errors.Is(err, ErrNotRecorded) {
		return Status{Reason: "The toolchain has not been checked: run bench-daemon install"}
	}
	if err != nil {
		return Status{Reason: err.Error()}
	}
	runner := c.Runner
	if c.RunnerWith != nil {
		runner = c.RunnerWith(record.Dirs())
	}
	return Recheck(ctx, runner, record)
}

// Read is Status in the shape of bench.info's tasks field. This daemon runs
// chats, agents' tasks and personal tasks, and gives a run the Jira login Dash
// answers with, so it says so.
func (c Checker) Read(ctx context.Context) *standards.BenchInfoV1PayloadTasks {
	status := c.Status(ctx)
	tasks := &standards.BenchInfoV1PayloadTasks{Ready: status.Ready, Chat: new(true), Agents: new(true), Personal: new(true), Jira: new(true)}
	if status.Reason != "" {
		reason := truncateRunes(status.Reason, maxReasonRunes)
		tasks.Reason = &reason
	}
	if c.Sandbox != nil {
		tasks.Sandbox = c.Sandbox.Probe(ctx)
	}
	record := status.Record
	if record.Node.Path != "" {
		tasks.Node = &standards.BenchInfoV1PayloadTasksNode{Path: record.Node.Path, Version: record.Node.Version}
	}
	if record.Claude.Path != "" {
		tasks.Claude = &standards.BenchInfoV1PayloadTasksClaude{Path: record.Claude.Path, Version: record.Claude.Version}
	}
	if record.Git.Path != "" {
		tasks.Git = &standards.BenchInfoV1PayloadTasksGit{Path: record.Git.Path, Version: record.Git.Version}
	}
	return tasks
}

func truncateRunes(text string, limit int) string {
	runes := []rune(text)
	if len(runes) <= limit {
		return text
	}
	return string(runes[:limit])
}
