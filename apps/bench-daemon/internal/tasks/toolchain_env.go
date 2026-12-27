package tasks

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"slices"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/toolchain"
)

// ErrRecordUnreadable means the toolchain record is there and cannot be read.
var ErrRecordUnreadable = errors.New("the toolchain record cannot be read")

// ToolchainEnv answers where the bench's node, claude and git are: from the
// toolchain record that install wrote when there is one, since a service's own
// PATH lacks what nvm, fnm and volta install, and otherwise from the PATH.
type ToolchainEnv struct {
	// Store is read for the toolchain record. A missing record means every tool
	// is looked up on the PATH.
	Store toolchain.Store

	// Locate finds a program on the PATH. Nil means exec.LookPath.
	Locate func(program string) (string, error)

	// LocateFlightRules finds flight-rules, searching toolDirs before anywhere
	// else. Nil means the bench has none.
	LocateFlightRules func(toolDirs []string) (string, error)

	// AgenticStateDir is the session mailbox root, handed to each runner.
	AgenticStateDir string

	// DashStateDir is the hooks state root, handed to each runner.
	DashStateDir string
}

// Environment answers the environment for a runner. It fails when node or
// claude is missing, still answering the directories of the tools it did find,
// and when the record cannot be read or says the bench runs no tasks. A git that
// is missing is left out, since a task with no repository does not need it, and
// so is a missing flight-rules, which only a mission needs.
func (e ToolchainEnv) Environment(context.Context) (Environment, error) {
	state := Environment{AgenticStateDir: e.AgenticStateDir, DashStateDir: e.DashStateDir}
	record, err := e.record()
	if err != nil {
		return state, err
	}
	node, nodeErr := e.tool(record.Node, "node")
	claude, claudeErr := e.tool(record.Claude, "claude")
	git, err := e.tool(record.Git, "git")
	if err != nil {
		git = ""
	}

	var dirs []string
	for _, path := range []string{node, claude, git} {
		if path == "" {
			continue
		}
		if dir := filepath.Dir(path); !slices.Contains(dirs, dir) {
			dirs = append(dirs, dir)
		}
	}
	state.ClaudePath, state.ToolDirs = claude, dirs
	if e.LocateFlightRules != nil {
		if found, err := e.LocateFlightRules(dirs); err == nil {
			state.FlightRulesPath = found
		}
	}
	return state, cmp.Or(nodeErr, claudeErr)
}

func (e ToolchainEnv) record() (toolchain.Record, error) {
	record, err := e.Store.Load()
	if errors.Is(err, toolchain.ErrNotRecorded) {
		return toolchain.Record{Tasks: true}, nil
	}
	if err != nil {
		return toolchain.Record{}, fmt.Errorf("%w: %w", ErrRecordUnreadable, err)
	}
	if !record.Tasks {
		return toolchain.Record{}, errors.New("tasks are turned off on this bench (installed with --no-tasks)")
	}
	return record, nil
}

func (e ToolchainEnv) tool(recorded toolchain.Tool, program string) (string, error) {
	if recorded.Path != "" {
		if _, err := os.Stat(recorded.Path); err != nil {
			return "", fmt.Errorf("%s is missing: %s is gone", program, recorded.Path)
		}
		return recorded.Path, nil
	}

	locate := e.Locate
	if locate == nil {
		locate = exec.LookPath
	}
	found, err := locate(program)
	if err != nil {
		return "", fmt.Errorf("%s is missing: %w", program, err)
	}
	absolute, err := filepath.Abs(found)
	if err != nil {
		return "", fmt.Errorf("%s is missing: %w", program, err)
	}
	return absolute, nil
}
