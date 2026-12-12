package harnessupdate

import (
	"context"
	"errors"
	"fmt"

	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// The compiled actions Dash may ask for by id, beside the harnesses. Each is
// code in this package, not a command line, and takes nothing from the request.
const (
	// BenchDaemonAction installs the newest signed bench-daemon release now and
	// restarts the service.
	BenchDaemonAction = "bench-daemon"
	// ClaudePluginsAction updates the Claude Code marketplaces and plugins and
	// re-points the flight-rules command.
	ClaudePluginsAction = "claude-plugins"
)

// IsAction says whether id names a compiled action rather than a harness.
func IsAction(id string) bool {
	return id == BenchDaemonAction || id == ClaudePluginsAction
}

// DaemonUpdate is what updating the bench daemon found. Replaced is true when
// the binary on disk is now newer than the running process.
type DaemonUpdate struct {
	Version  string
	Replaced bool
}

// DaemonUpdates is the bench daemon's own signed self-update.
type DaemonUpdates interface {
	// RunsAsService says whether a service manager would restart the daemon
	// after it exits.
	RunsAsService() bool
	// Update installs the newest release when it is newer than the running one,
	// serialized with the daemon's own hourly check.
	Update(ctx context.Context) (DaemonUpdate, error)
}

func (u *Updater) runAction(ctx context.Context, id string) ending {
	if id == BenchDaemonAction {
		return u.updateDaemon(ctx)
	}
	return u.updatePlugins(ctx)
}

func (u *Updater) updateDaemon(ctx context.Context) ending {
	if u.Daemon == nil || !u.Daemon.RunsAsService() {
		return failed("Refused: the bench daemon is not running as a service, so exiting after an update would stop it for good. Nothing changed.")
	}

	u.say("updating the bench daemon")
	update, err := u.Daemon.Update(ctx)
	if err != nil {
		if errors.Is(err, context.Canceled) && ctx.Err() != nil {
			return ending{}
		}
		return failed(fmt.Sprintf("Updating the bench daemon failed: %v", err))
	}

	if !update.Replaced {
		return ending{
			outcome: standards.BenchCommandResultV2PayloadOutcomeUpdated,
			tail:    fmt.Sprintf("The bench daemon is at version %s, the newest release.", update.Version),
			version: update.Version,
		}
	}
	u.restartPending = true
	return ending{
		outcome: standards.BenchCommandResultV2PayloadOutcomeUpdated,
		tail:    fmt.Sprintf("Installed bench daemon %s. Restarting to run it.", update.Version),
		version: update.Version,
	}
}
