package command

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
)

// ErrUsage means the arguments did not name a subcommand the daemon has.
var ErrUsage = errors.New("usage: bench-daemon pair [--api-url URL] | run | status | update [--check] | install [--headless] [--dry-run] [--no-tasks] | uninstall [--dry-run] | unpair")

// Execute runs the subcommand named by args, which exclude the program name.
func (d *Daemon) Execute(ctx context.Context, args []string) error {
	if len(args) == 0 {
		return ErrUsage
	}

	rest := args[1:]
	switch args[0] {
	case "pair":
		return d.executePair(ctx, rest)
	case "run":
		return d.executeWithoutFlags(rest, func() error { return d.serveWithUpdates(ctx) })
	case "status":
		return d.executeWithoutFlags(rest, func() error { return d.Status(ctx) })
	case "update":
		return d.executeUpdate(ctx, rest)
	case "install":
		return d.executeInstall(ctx, rest)
	case "uninstall":
		return d.executeServiceChange(ctx, "uninstall", rest, d.Uninstall)
	case "unpair":
		return d.executeWithoutFlags(rest, func() error { return d.Unpair(ctx) })
	default:
		return ErrUsage
	}
}

func (d *Daemon) executePair(ctx context.Context, args []string) error {
	flags := flag.NewFlagSet("pair", flag.ContinueOnError)
	flags.SetOutput(io.Discard)
	apiURL := flags.String("api-url", "", "where Dash is, such as https://dash.example.com")
	if err := flags.Parse(args); err != nil {
		return fmt.Errorf("pair: %w", err)
	}
	if flags.NArg() > 0 {
		return ErrUsage
	}
	return d.Pair(ctx, *apiURL)
}

func (d *Daemon) executeUpdate(ctx context.Context, args []string) error {
	flags := flag.NewFlagSet("update", flag.ContinueOnError)
	flags.SetOutput(io.Discard)
	checkOnly := flags.Bool("check", false, "say whether a newer release exists instead of installing it")
	if err := flags.Parse(args); err != nil {
		return fmt.Errorf("update: %w", err)
	}
	if flags.NArg() > 0 {
		return ErrUsage
	}
	return d.Update(ctx, *checkOnly)
}

func (d *Daemon) executeWithoutFlags(args []string, run func() error) error {
	if len(args) > 0 {
		return ErrUsage
	}
	return run()
}

func (d *Daemon) executeInstall(ctx context.Context, args []string) error {
	flags := flag.NewFlagSet("install", flag.ContinueOnError)
	flags.SetOutput(io.Discard)
	dryRun := flags.Bool("dry-run", false, "print the file and commands instead of changing anything")
	headless := flags.Bool("headless", false, "install a macOS LaunchDaemon that runs with nobody logged in; needs sudo")
	noTasks := flags.Bool("no-tasks", false, "skip the check for Node, claude and git, for a bench that only sends heartbeats")
	if err := flags.Parse(args); err != nil {
		return fmt.Errorf("install: %w", err)
	}
	if flags.NArg() > 0 {
		return ErrUsage
	}
	if *headless {
		return d.InstallHeadless(ctx, *dryRun, *noTasks)
	}
	return d.Install(ctx, *dryRun, *noTasks)
}

func (d *Daemon) executeServiceChange(ctx context.Context, name string, args []string, change func(context.Context, bool) error) error {
	flags := flag.NewFlagSet(name, flag.ContinueOnError)
	flags.SetOutput(io.Discard)
	dryRun := flags.Bool("dry-run", false, "print the file and commands instead of changing anything")
	if err := flags.Parse(args); err != nil {
		return fmt.Errorf("%s: %w", name, err)
	}
	if flags.NArg() > 0 {
		return ErrUsage
	}
	return change(ctx, *dryRun)
}
