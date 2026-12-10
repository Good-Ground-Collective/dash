// Package service installs the bench daemon into the operating system's own
// service manager, launchd on macOS and systemd on Linux, so a bench reports
// from the moment it boots without a terminal left open.
package service

import (
	"errors"
	"fmt"
)

// ErrUnsupportedOS means the bench's operating system has no service manager
// the daemon knows how to install into.
var ErrUnsupportedOS = errors.New("this operating system has no supported service manager; run `bench-daemon run` under your own supervisor")

// ManagedVariable is the environment variable both service definitions set to
// 1 for the daemon they start, which is how `run` knows a service manager
// started it and may update itself. A `bench-daemon run` typed in a terminal
// never has it.
const ManagedVariable = "BENCH_DAEMON_SERVICE"

// The command that installs each mode, the one place they are spelled.
const (
	// InstallCommand installs the user's own service, run from the user's
	// session: the agent on macOS, the systemd user unit on Linux.
	InstallCommand = "bench-daemon install"

	// SudoInstallCommand installs the agent as root, for the invoking user.
	SudoInstallCommand = "sudo " + InstallCommand

	// HeadlessInstallCommand installs the headless daemon.
	HeadlessInstallCommand = SudoInstallCommand + " --headless"

	// UninstallCommand removes the service of the account that runs it.
	UninstallCommand = "sudo bench-daemon uninstall"
)

// Environment is what a service definition needs to know about the bench.
type Environment struct {
	// Executable is the absolute path of the bench-daemon binary the service
	// runs.
	Executable string

	// Home is the user's home directory.
	Home string

	// ConfigDir is the user's config directory, where systemd looks for user
	// units.
	ConfigDir string

	// Username is the account the service runs as.
	Username string

	// UID is that account's numeric id.
	UID string

	// GID is the numeric id of that account's primary group.
	GID string
}

// Ownership names files a service installed by root must hand to the user the
// service runs as, so the user can still write them later.
type Ownership struct {
	// UID and GID are the user's numeric ids.
	UID, GID int

	// Paths are the files and directories to hand over.
	Paths []string
}

// LoadCheck asks a service manager whether a service is loaded.
type LoadCheck struct {
	// Name is what the manager calls the service.
	Name string

	// Command succeeds while the service is loaded and fails once it is gone.
	Command Command
}

// SessionCheck asks a service manager whether the current process is in the
// session the manager can load the service in.
type SessionCheck struct {
	// Command prints the name of the current session.
	Command Command

	// Want is the session name that can load the service.
	Want string

	// Where says where to run `bench-daemon install` instead, when the current
	// session cannot load the service.
	Where string

	// RootStart is the command root can run to load the service into the
	// user's session from any other session. Install never runs it; it only
	// prints it.
	RootStart Command

	// Restart restarts a loaded service in place, without unloading it, which
	// works from a session that cannot load the service.
	Restart []Command
}

// Definition is one service manager's way of running `bench-daemon run` for
// the current user: the file it reads and the commands that drive it.
type Definition interface {
	// Mode names how the service runs, for status: "agent", "headless" or
	// "systemd".
	Mode() string

	// RequiresRoot is true for a service that lives in a system domain, which
	// only root may install or remove.
	RequiresRoot() bool

	// Ownership is what install, run as root, hands to the user the service
	// runs as. It is false when everything the service writes is the user's
	// already.
	Ownership() (Ownership, bool)

	// UnitPath is the service file the manager reads.
	UnitPath() string

	// Render is the content of the service file.
	Render() ([]byte, error)

	// Directories are the directories that must exist before the service
	// starts, the one holding the service file and the one holding logs.
	Directories() []string

	// PrepareCommands are the steps that help the service survive a reboot
	// but that the user may not be allowed to do, so a failure is reported
	// and install goes on.
	PrepareCommands() []Command

	// StartCommands make the manager load the service file and start the
	// service.
	StartCommands() []Command

	// LoadCheck is how to ask the manager whether the service is still
	// loaded, for a manager that unloads a service asynchronously and so
	// must be waited on before the service is loaded again. It is false for
	// a manager whose stop commands finish the job.
	LoadCheck() (LoadCheck, bool)

	// SessionCheck is how to ask the manager which session this process is
	// in, for a manager that loads a service only from the user's graphical
	// session. It is false for a manager that works from any session.
	SessionCheck() (SessionCheck, bool)

	// RunningCheck is the command that asks the manager about the service's
	// process.
	RunningCheck() Command

	// IsRunning reads the output and error of RunningCheck and says whether
	// the service's process is running.
	IsRunning(output []byte, err error) bool

	// StopCommands stop the service and stop the manager from starting it
	// again.
	StopCommands() []Command

	// AfterRemoveCommands tell the manager the service file is gone.
	AfterRemoveCommands() []Command

	// Leftovers are the paths uninstall deletes: the service file and the
	// log files.
	Leftovers() []string

	// LogLocation says where the service's output goes and how to read it.
	LogLocation() string

	// UninstallNote is what uninstall cannot undo and what the user can do
	// about it, or empty when it undoes everything.
	UninstallNote() string
}

// ErrHeadlessUnsupported means the bench's operating system has no headless
// install: only macOS needs one, because a Linux user service already starts
// at boot and survives logout once lingering is on.
var ErrHeadlessUnsupported = errors.New("--headless installs a macOS LaunchDaemon; a Linux service already runs at boot without a login")

// ErrHeadlessAsRoot means a headless install was asked to run the daemon as
// root, which would read root's keychain instead of the bench user's.
var ErrHeadlessAsRoot = errors.New("a headless install runs the daemon as your own account; run `" + HeadlessInstallCommand + "` from that account, not from a root shell")

// Headless returns the definition that keeps the daemon running with nobody
// logged in on goos, which only macOS has: a LaunchDaemon that runs as the
// user in env.
func Headless(goos string, env Environment) (LaunchDaemon, error) {
	if goos != "darwin" {
		return LaunchDaemon{}, fmt.Errorf("%s: %w", goos, ErrHeadlessUnsupported)
	}
	return LaunchDaemon{Environment: env}, nil
}

// For returns the service definition for goos, such as runtime.GOOS.
func For(goos string, env Environment) (Definition, error) {
	switch goos {
	case "darwin":
		return Launchd{Environment: env}, nil
	case "linux":
		return Systemd{Environment: env}, nil
	default:
		return nil, fmt.Errorf("%s: %w", goos, ErrUnsupportedOS)
	}
}
