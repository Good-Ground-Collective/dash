package command

import (
	"context"
	"errors"
	"fmt"
	"path/filepath"
	"strings"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/service"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/toolchain"
)

// ErrToolchain means Node, the claude CLI or git is missing or too old, so the
// bench cannot run tasks.
var ErrToolchain = errors.New("this bench cannot run tasks")

const headlessToolchainHint = "a headless install runs under sudo, whose PATH may lack the tools in your shell: install them system-wide or run install with --no-tasks"

// recordToolchain resolves node, claude and git from the installing shell's
// PATH and keeps their absolute paths and versions in toolchain.json, which the
// service reads because its own PATH lacks nvm, fnm and volta. It fails with
// ErrToolchain, naming each tool that is missing or too old, before anything is
// installed. With noTasks it records only that tasks are off. With dryRun it
// reports and writes nothing. A Daemon with no Toolchain checks nothing.
func (d *Daemon) recordToolchain(ctx context.Context, installer *service.Installer, dryRun, noTasks bool) error {
	if d.Toolchain == nil {
		return nil
	}
	if noTasks {
		return d.keepToolchain(installer, toolchain.Record{Tasks: false}, dryRun, "Tasks are off: this bench only sends heartbeats")
	}

	record, problems := toolchain.Resolve(ctx, d.Toolchain.Runner, d.now().UTC())
	if len(problems) > 0 {
		return d.toolchainError(installer, problems)
	}
	return d.keepToolchain(installer, record, dryRun, fmt.Sprintf("Found node %s, claude %s and git %s", record.Node.Version, record.Claude.Version, record.Git.Version))
}

func (d *Daemon) keepToolchain(installer *service.Installer, record toolchain.Record, dryRun bool, found string) error {
	if dryRun {
		d.say("%s. Would write %s.", found, d.Toolchain.Store.Path)
		return nil
	}
	created := missingDirectories(filepath.Dir(d.Toolchain.Store.Path))
	if err := d.Toolchain.Store.Save(record); err != nil {
		return fmt.Errorf("record the toolchain: %w", err)
	}
	if err := installer.HandToUser(false, append(created, d.Toolchain.Store.Path)...); err != nil {
		return fmt.Errorf("record the toolchain: %w", err)
	}
	d.say("%s. Wrote %s.", found, d.Toolchain.Store.Path)
	return nil
}

func (d *Daemon) toolchainError(installer *service.Installer, problems []toolchain.Problem) error {
	messages := make([]string, 0, len(problems)+1)
	for _, problem := range problems {
		messages = append(messages, problem.Message)
	}
	if installer.Definition.RequiresRoot() {
		messages = append(messages, headlessToolchainHint)
	}
	return fmt.Errorf("%w: %s", ErrToolchain, strings.Join(messages, "; "))
}
