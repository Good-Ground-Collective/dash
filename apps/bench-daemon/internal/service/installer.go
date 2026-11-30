package service

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"strings"
)

const (
	directoryMode = 0o755
	unitFileMode  = 0o644
)

// Installer puts a Definition into the service manager and takes it out
// again.
type Installer struct {
	Definition Definition
	Runner     Runner
	Out        io.Writer
}

// Installed reports whether the service file exists.
func (i Installer) Installed() bool {
	_, err := os.Stat(i.Definition.UnitPath())
	return err == nil
}

// Install writes the service file and starts the service. A service that is
// already installed is stopped first so the new file takes effect. With
// dryRun it prints the file and the commands instead and changes nothing.
func (i Installer) Install(ctx context.Context, dryRun bool) error {
	unit, err := i.Definition.Render()
	if err != nil {
		return err
	}

	if i.Installed() {
		i.runBestEffort(ctx, dryRun, i.Definition.StopCommands())
	}
	i.runBestEffort(ctx, dryRun, i.Definition.PrepareCommands())

	if err := i.writeUnit(unit, dryRun); err != nil {
		return err
	}
	for _, command := range i.Definition.StartCommands() {
		if err := i.run(ctx, dryRun, command); err != nil {
			return err
		}
	}

	if !dryRun {
		i.say("Installed and started. Logs: %s.", i.Definition.LogLocation())
	}
	return nil
}

// Uninstall stops the service and deletes the service file and the logs. With
// dryRun it prints the commands and paths instead and changes nothing.
func (i Installer) Uninstall(ctx context.Context, dryRun bool) error {
	if !i.Installed() {
		i.say("The service is not installed. Nothing to remove.")
		return nil
	}

	i.runBestEffort(ctx, dryRun, i.Definition.StopCommands())
	for _, leftover := range i.Definition.Leftovers() {
		if err := i.remove(leftover, dryRun); err != nil {
			return err
		}
	}
	i.runBestEffort(ctx, dryRun, i.Definition.AfterRemoveCommands())

	if !dryRun {
		i.say("Uninstalled. The service is stopped and its files are removed.")
		if note := i.Definition.UninstallNote(); note != "" {
			i.say("%s", note)
		}
	}
	return nil
}

func (i Installer) writeUnit(unit []byte, dryRun bool) error {
	path := i.Definition.UnitPath()
	if dryRun {
		i.say("Would write %s:\n%s", path, unit)
		return nil
	}

	for _, directory := range i.Definition.Directories() {
		if err := os.MkdirAll(directory, directoryMode); err != nil {
			return fmt.Errorf("create %s: %w", directory, err)
		}
	}
	if err := os.WriteFile(path, unit, unitFileMode); err != nil {
		return fmt.Errorf("write %s: %w", path, err)
	}
	i.say("Wrote %s.", path)
	return nil
}

func (i Installer) remove(path string, dryRun bool) error {
	if dryRun {
		i.say("Would remove %s", path)
		return nil
	}
	if err := os.RemoveAll(path); err != nil {
		return fmt.Errorf("remove %s: %w", path, err)
	}
	return nil
}

func (i Installer) run(ctx context.Context, dryRun bool, command Command) error {
	if dryRun {
		i.say("Would run: %s", command)
		return nil
	}

	output, err := i.Runner.Run(ctx, command)
	if err != nil {
		return fmt.Errorf("%w: %s", err, strings.TrimSpace(string(output)))
	}
	return nil
}

func (i Installer) runBestEffort(ctx context.Context, dryRun bool, commands []Command) {
	for _, command := range commands {
		err := i.run(ctx, dryRun, command)
		if err != nil && !errors.Is(err, context.Canceled) {
			i.say("Could not run `%s`. Run it yourself to finish. (%v)", command, err)
		}
	}
}

func (i Installer) say(format string, args ...any) {
	_, _ = fmt.Fprintf(i.Out, format+"\n", args...)
}
