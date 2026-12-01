// Package harness finds the agent harnesses installed on a bench and reads
// their versions. The harnesses it knows, and the command that prints each
// one's version, are fixed here: nothing Dash sends or the bench's files hold
// is ever run.
package harness

import (
	"context"
	"regexp"
	"slices"
	"time"

	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const (
	commandTimeout = 10 * time.Second
	maxVersion     = 100
)

// Known is a harness the daemon looks for: its id in Dash, the program that
// prints its version, and the arguments that make it do so.
type Known struct {
	ID      string
	Program string
	Args    []string
}

// Allowlist is every harness the daemon knows how to find.
func Allowlist() []Known {
	return []Known{
		{ID: "claude-code", Program: "claude", Args: []string{"--version"}},
		{ID: "codex", Program: "codex", Args: []string{"--version"}},
		{ID: "gemini-cli", Program: "gemini", Args: []string{"--version"}},
		{ID: "cursor-agent", Program: "cursor-agent", Args: []string{"--version"}},
		{ID: "opencode", Program: "opencode", Args: []string{"--version"}},
		{ID: "aider", Program: "aider", Args: []string{"--version"}},
		{ID: "copilot-cli", Program: "copilot", Args: []string{"--version"}},
	}
}

// Finder looks for each known harness on the bench.
type Finder struct {
	// Runner runs each version command.
	Runner ExecRunner

	// Harnesses are the harnesses to look for. Nil means Allowlist.
	Harnesses []Known

	// Timeout bounds each version command. Zero means ten seconds.
	Timeout time.Duration
}

// Find runs each known harness's version command and answers the harnesses
// that are installed, in allowlist order. A harness is left out when it is not
// installed, does not answer in time, or prints no version that can be read, so
// the list holds only versions Dash can show.
func (f Finder) Find(ctx context.Context) (standards.BenchHarnessesV1Payload, error) {
	known := f.known()
	timeout := f.timeout()

	found := []standards.BenchHarnessesV1PayloadHarnessesElem{}
	for _, harness := range known {
		if err := ctx.Err(); err != nil {
			return standards.BenchHarnessesV1Payload{}, err
		}

		version, ok := f.versionOf(ctx, harness, timeout)
		if ok {
			found = append(found, standards.BenchHarnessesV1PayloadHarnessesElem{ID: harness.ID, Version: version})
		}
	}
	return standards.BenchHarnessesV1Payload{Harnesses: slices.Clip(found)}, nil
}

// VersionOf runs the version command of the known harness with this id and
// answers its version, or false when the id is not known, the harness is not
// installed, or it prints no version that can be read.
func (f Finder) VersionOf(ctx context.Context, id string) (string, bool) {
	for _, harness := range f.known() {
		if harness.ID == id {
			return f.versionOf(ctx, harness, f.timeout())
		}
	}
	return "", false
}

func (f Finder) known() []Known {
	if f.Harnesses == nil {
		return Allowlist()
	}
	return f.Harnesses
}

func (f Finder) timeout() time.Duration {
	if f.Timeout == 0 {
		return commandTimeout
	}
	return f.Timeout
}

func (f Finder) versionOf(ctx context.Context, harness Known, timeout time.Duration) (string, bool) {
	running, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	printed, err := f.Runner.Run(running, harness.Program, harness.Args...)
	if err != nil {
		return "", false
	}
	return ParseVersion(printed)
}

var versionPattern = regexp.MustCompile(`\d+(?:\.\d+)+(?:[-+][0-9A-Za-z.+-]+)?`)

// ParseVersion takes the first version number out of what a harness printed,
// such as 2.0.5 from "2.0.5 (Claude Code)" or 0.46.0 from "codex-cli 0.46.0".
// It is false when nothing printed looks like a version.
func ParseVersion(printed string) (string, bool) {
	version := versionPattern.FindString(printed)
	if version == "" || len(version) > maxVersion {
		return "", false
	}
	return version, true
}
