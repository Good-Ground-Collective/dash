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
}

// LoadCheck asks a service manager whether a service is loaded.
type LoadCheck struct {
	// Name is what the manager calls the service.
	Name string

	// Command succeeds while the service is loaded and fails once it is gone.
	Command Command
}

// Definition is one service manager's way of running `bench-daemon run` for
// the current user: the file it reads and the commands that drive it.
type Definition interface {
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
