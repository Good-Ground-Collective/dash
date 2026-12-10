package service

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"strings"
	"time"
)

const (
	directoryMode = 0o755
	unitFileMode  = 0o644

	defaultUnloadTimeout = 10 * time.Second
	defaultPollInterval  = 250 * time.Millisecond

	// launchdBootstrapRaceExitCode is what launchctl bootstrap exits with
	// when launchd is still tearing down the agent it is asked to load.
	launchdBootstrapRaceExitCode = 5
)

// ErrNeedsRoot means the service lives in a system domain that only root can
// change.
var ErrNeedsRoot = errors.New("this needs root; run the same bench-daemon command with sudo")

// Installer puts a Definition into the service manager and takes it out
// again.
type Installer struct {
	Definition Definition
	Runner     Runner
	Out        io.Writer

	// Other is the definition of the other way to run the daemon, such as the
	// user agent for a headless install, which install removes first so a
	// bench never runs both. Nil means there is none.
	Other Definition

	// Prepare runs once install has checked that it may change the system and
	// before it changes anything, so work that can still refuse, such as
	// moving the bench key where the service can read it, leaves the bench as
	// it was. It is not run for a dry run's changes: dryRun tells it so. Nil
	// means there is none.
	Prepare func(ctx context.Context, dryRun bool) error

	// IsRoot says whether the process is root. Nil asks the operating system.
	IsRoot func() bool

	// Chown hands a path to a user. Nil means os.Lchown.
	Chown func(path string, uid, gid int) error

	// UnloadTimeout bounds the wait for a stopped service to unload. Zero
	// means ten seconds.
	UnloadTimeout time.Duration

	// PollInterval is the pause between asking whether the service has
	// unloaded. Zero means a quarter of a second.
	PollInterval time.Duration
}

// Conflict says whether the service file is not this account's, for a
// definition whose file is shared by every account on the machine. It is nil
// for any other definition and when the file is absent or this account's.
func (i Installer) Conflict() error {
	return conflict(i.Definition)
}

// sharedDefinition is a Definition whose service file is shared by every
// account on the machine, so it can belong to another account.
type sharedDefinition interface {
	// Conflict is nil when the file is absent or this account's, a
	// *ForeignServiceError when it is another account's, and an error wrapping
	// ErrUnitUnreadable when its owner cannot be told.
	Conflict() error
}

var _ sharedDefinition = LaunchDaemon{}

func conflict(definition Definition) error {
	shared, ok := definition.(sharedDefinition)
	if !ok {
		return nil
	}
	return shared.Conflict()
}

// Installed reports whether this account's service file exists. A shared file
// that belongs to another account, or whose owner is unknown, is not this
// account's service.
func (i Installer) Installed() bool {
	if _, err := os.Stat(i.Definition.UnitPath()); err != nil {
		return false
	}
	return i.Conflict() == nil
}

// Running reports whether the service manager says this account's service
// process is running, not merely that its file exists. A shared service that
// is another account's is not.
func (i Installer) Running(ctx context.Context) bool {
	if i.Conflict() != nil {
		return false
	}
	output, err := i.Runner.Run(ctx, i.Definition.RunningCheck())
	return i.Definition.IsRunning(output, err)
}

// Install writes the service file and starts the service. A service that is
// already installed is stopped first so the new file takes effect. Where the
// service manager unloads asynchronously, install waits for the unload and
// retries once a start that raced it. Where the manager loads services only
// from the graphical session and install runs elsewhere, such as over SSH, it
// restarts a loaded service in place when the file is unchanged, refuses
// before touching anything when the file would change, and otherwise tries to
// load it. A service that does not start is an error that says the daemon is
// not running and how to start it. Install never runs sudo; it prints the
// command. With dryRun it prints the file and the commands instead and changes
// nothing, but may ask the manager read-only questions.
func (i Installer) Install(ctx context.Context, dryRun bool) error {
	if err := i.requireRoot(i.Definition, dryRun, i.installCommand()); err != nil {
		return err
	}
	if err := i.Conflict(); err != nil {
		return i.withRemovalAdvice(i.Definition, err)
	}
	unit, err := i.Definition.Render()
	if err != nil {
		return err
	}
	if i.Prepare != nil {
		if err := i.Prepare(ctx, dryRun); err != nil {
			return err
		}
	}
	if err := i.replaceOther(ctx, dryRun); err != nil {
		return err
	}

	var outside *SessionCheck
	if session, ok := i.Definition.SessionCheck(); ok && !i.inSession(ctx, session) {
		outside = &session
		restarted, err := i.restartInPlace(ctx, unit, dryRun, session)
		if err != nil || restarted {
			return err
		}
	}

	if outside == nil {
		if err := i.stopRunning(ctx, dryRun); err != nil {
			return err
		}
	}
	i.runBestEffort(ctx, dryRun, i.Definition.PrepareCommands())

	if err := i.writeUnit(unit, dryRun); err != nil {
		return err
	}
	if err := i.HandToUser(dryRun, ownedPaths(i.Definition)...); err != nil {
		return err
	}
	for _, command := range i.Definition.StartCommands() {
		if err := i.start(ctx, dryRun, command); err != nil {
			return i.notRunning(err, outside)
		}
	}

	if !dryRun {
		i.say("Installed and started. Logs: %s.", i.Definition.LogLocation())
	}
	return nil
}

func (i Installer) inSession(ctx context.Context, session SessionCheck) bool {
	output, err := i.Runner.Run(ctx, session.Command)
	return err == nil && strings.TrimSpace(string(output)) == session.Want
}

// recovery names both ways to load the service from a session that cannot.
func (i Installer) recovery(session SessionCheck) string {
	return fmt.Sprintf("either run `bench-daemon install` from %s, or from this shell run `%s` (root can load it into your GUI domain)",
		session.Where, session.RootStart)
}

// commandText joins commands into the one line a user can paste.
func commandText(commands []Command) string {
	texts := make([]string, len(commands))
	for n, command := range commands {
		texts[n] = command.String()
	}
	return strings.Join(texts, " && ")
}

// restartInPlace handles install from a session that cannot load the service.
// It reports true when the loaded service was restarted and install is done,
// and false when the service is not loaded and install should go on. It
// refuses when the file would change, because unloading the service would
// leave no way to load it again from here.
func (i Installer) restartInPlace(ctx context.Context, unit []byte, dryRun bool, session SessionCheck) (bool, error) {
	check, ok := i.Definition.LoadCheck()
	if !ok || !i.loaded(ctx, check) {
		return false, nil
	}

	path := i.Definition.UnitPath()
	current, err := os.ReadFile(path)
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return false, fmt.Errorf("read %s to compare it with the new file: %w", path, err)
	}
	if err != nil || !bytes.Equal(current, unit) {
		return false, fmt.Errorf("%s is loaded and its file would change, but this session cannot load it again, so nothing was changed; "+
			"either run `bench-daemon install` from %s, or from this shell run `%s` and then `bench-daemon install` again, "+
			"which writes the new file and prints the command to load it if it cannot",
			check.Name, session.Where, commandText(i.Definition.StopCommands()))
	}

	for _, command := range session.Restart {
		if err := i.run(ctx, dryRun, command); err != nil {
			return false, fmt.Errorf("restart %s: %w", check.Name, err)
		}
	}
	if !dryRun {
		i.say("Restarted %s in place; its file is unchanged. Logs: %s.", check.Name, i.Definition.LogLocation())
	}
	return true, nil
}

// notRunning says plainly that the daemon is not running after a start that
// failed, and how to start it.
func (i Installer) notRunning(err error, outside *SessionCheck) error {
	if outside != nil {
		return fmt.Errorf("the daemon is not running: %w; this session cannot load it; %s", err, i.recovery(*outside))
	}
	return fmt.Errorf("the daemon is not running: %w; start it with `%s`", err, i.manualStart())
}

// Uninstall stops the service and deletes the service file and the logs. With
// dryRun it prints the commands and paths instead and changes nothing.
func (i Installer) Uninstall(ctx context.Context, dryRun bool) error {
	if err := i.Conflict(); errors.Is(err, ErrUnitUnreadable) {
		return i.withRemovalAdvice(i.Definition, err)
	}
	if !i.Installed() {
		i.say("The service is not installed. Nothing to remove.")
		return nil
	}
	if err := i.requireRoot(i.Definition, dryRun, UninstallCommand); err != nil {
		return err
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

// AsRoot reports whether the process is root, which under sudo is the case
// even though the service is for the user who ran sudo.
func (i Installer) AsRoot() bool {
	if i.IsRoot != nil {
		return i.IsRoot()
	}
	return os.Geteuid() == 0
}

// installCommand is the command that installs i.Definition's mode as root.
func (i Installer) installCommand() string {
	if i.Definition.RequiresRoot() {
		return HeadlessInstallCommand
	}
	return SudoInstallCommand
}

// requireRoot refuses a change to definition's system domain unless the
// process is root, and names rerun, the command that does it with sudo.
func (i Installer) requireRoot(definition Definition, dryRun bool, rerun string) error {
	if dryRun || !definition.RequiresRoot() || i.AsRoot() {
		return nil
	}
	return fmt.Errorf("the %s service is installed in a system domain: %w (run `%s`)",
		definition.Mode(), ErrNeedsRoot, rerun)
}

func ownedPaths(definition Definition) []string {
	ownership, ok := definition.Ownership()
	if !ok {
		return nil
	}
	return ownership.Paths
}

// HandToUser makes the user the service runs as the owner of the paths that
// exist, for a service that root installs, so files root created stay
// writable by the user. It does nothing for a service that is the user's own.
func (i Installer) HandToUser(dryRun bool, paths ...string) error {
	ownership, ok := i.Definition.Ownership()
	if !ok || (!dryRun && !i.AsRoot()) {
		return nil
	}

	chown := i.Chown
	if chown == nil {
		chown = os.Lchown
	}
	for _, path := range paths {
		if dryRun {
			i.say("Would hand %s to uid %d", path, ownership.UID)
			continue
		}
		if _, err := os.Lstat(path); errors.Is(err, fs.ErrNotExist) {
			continue
		}
		if err := chown(path, ownership.UID, ownership.GID); err != nil {
			return fmt.Errorf("hand %s to the user the daemon runs as: %w", path, err)
		}
	}
	return nil
}

// replaceOther removes the other way of running the daemon, if it is
// installed, so a bench never has both. It stops the other service only when
// the service manager says it is loaded.
func (i Installer) replaceOther(ctx context.Context, dryRun bool) error {
	if i.Other == nil {
		return nil
	}
	path := i.Other.UnitPath()
	if _, err := os.Stat(path); err != nil {
		return nil
	}
	err := conflict(i.Other)
	var foreign *ForeignServiceError
	if errors.As(err, &foreign) {
		i.say("Left the %s service at %s alone: it belongs to the account %q.", i.Other.Mode(), foreign.Path, foreign.Account)
		return nil
	}
	if err != nil {
		return i.withRemovalAdvice(i.Other, err)
	}
	if err := i.requireRoot(i.Other, dryRun, i.installCommand()); err != nil {
		return fmt.Errorf("the %s service at %s must be replaced: %w", i.Other.Mode(), path, err)
	}

	i.say("Replacing the %s service at %s.", i.Other.Mode(), path)
	if check, ok := i.Other.LoadCheck(); !ok || dryRun || i.loaded(ctx, check) {
		i.runBestEffort(ctx, dryRun, i.Other.StopCommands())
	}
	if err := i.remove(path, dryRun); err != nil {
		return err
	}
	i.runBestEffort(ctx, dryRun, i.Other.AfterRemoveCommands())
	return nil
}

// withRemovalAdvice adds to an unreadable service file's error the commands
// that check its owner and then remove it, which neither install nor uninstall
// can do for a file whose owner is unknown. Any other error is returned as it
// is.
func (i Installer) withRemovalAdvice(definition Definition, err error) error {
	if !errors.Is(err, ErrUnitUnreadable) {
		return err
	}
	return fmt.Errorf("%w; its owner is unknown, so check it with `sudo plutil -p %s`; "+
		"only if it is yours or abandoned, remove it as root with `sudo %s` and `sudo rm %s`",
		err, definition.UnitPath(), commandText(definition.StopCommands()), definition.UnitPath())
}

func (i Installer) stopRunning(ctx context.Context, dryRun bool) error {
	check, asynchronous := i.Definition.LoadCheck()
	if !asynchronous || dryRun {
		if i.Installed() {
			i.runBestEffort(ctx, dryRun, i.Definition.StopCommands())
		}
		return nil
	}

	if !i.loaded(ctx, check) {
		return nil
	}
	i.runBestEffort(ctx, dryRun, i.Definition.StopCommands())
	return i.waitUnloaded(ctx, check)
}

func (i Installer) loaded(ctx context.Context, check LoadCheck) bool {
	_, err := i.Runner.Run(ctx, check.Command)
	return err == nil
}

func (i Installer) waitUnloaded(ctx context.Context, check LoadCheck) error {
	timeout := i.UnloadTimeout
	if timeout == 0 {
		timeout = defaultUnloadTimeout
	}
	deadline := time.NewTimer(timeout)
	defer deadline.Stop()

	for i.loaded(ctx, check) {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-deadline.C:
			return fmt.Errorf("%s is still loaded after %s; once `%s` fails, load it yourself with `%s`",
				check.Name, timeout, check.Command, i.manualStart())
		case <-time.After(i.pollInterval()):
		}
	}
	return nil
}

func (i Installer) manualStart() string {
	return commandText(i.Definition.StartCommands())
}

func (i Installer) pollInterval() time.Duration {
	if i.PollInterval == 0 {
		return defaultPollInterval
	}
	return i.PollInterval
}

func (i Installer) start(ctx context.Context, dryRun bool, command Command) error {
	err := i.run(ctx, dryRun, command)
	if _, asynchronous := i.Definition.LoadCheck(); !asynchronous || !racedUnload(err) {
		return err
	}

	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-time.After(i.pollInterval()):
	}

	if err := i.run(ctx, dryRun, command); err != nil {
		if racedUnload(err) {
			return fmt.Errorf("the service is not loaded; load it yourself with `%s`: %w", i.manualStart(), err)
		}
		return err
	}
	return nil
}

func racedUnload(err error) bool {
	var exit interface{ ExitCode() int }
	return errors.As(err, &exit) && exit.ExitCode() == launchdBootstrapRaceExitCode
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
