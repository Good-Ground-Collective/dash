package command

import (
	"context"
	"errors"
	"fmt"
	"os"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/service"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
)

// ErrServiceNotRunning is returned by status when the service file exists but
// the service manager reports no running process.
var ErrServiceNotRunning = errors.New("the service is installed but its process is not running")

// Status says whether this bench is paired and whether Dash accepts its key,
// without printing the key. It also says whether the service is installed and
// where its logs go, and when it is installed whether its process runs. It
// returns an error unless the bench is paired, Dash is reachable with its key
// and an installed service is running.
func (d *Daemon) Status(ctx context.Context) error {
	serviceErr := d.reportService(ctx)
	d.reportUpdates()

	bench, err := d.loadPairedBench(ctx)
	if errors.Is(err, ErrNotPaired) {
		d.say("Not paired. Run `bench-daemon pair --api-url <url>` to pair with Dash.")
		return err
	}
	if err != nil {
		return err
	}

	d.say("Paired as bench %q with %s.", bench.settings.BenchID, bench.settings.APIURL)
	d.say("The key is %s.", d.Keys.Location())
	d.reportHeartbeats(bench)
	d.reportSampling()
	d.reportTasks(ctx)

	_, err = d.fetchConfig(ctx, bench)
	if errors.Is(err, dash.ErrKeyRejected) {
		d.say("Dash rejected the key. Run `bench-daemon pair` again to get a new one.")
		return err
	}
	if err != nil {
		d.say("Could not reach Dash.")
		return err
	}

	d.say("Dash is reachable and accepts the key.")
	return serviceErr
}

func (d *Daemon) fetchConfig(ctx context.Context, bench pairedBench) (dash.ConfigAnswer, error) {
	client, err := dash.New(bench.settings.APIURL, d.benchHTTPClient(bench))
	if err != nil {
		return dash.ConfigAnswer{}, fmt.Errorf("config file: %w", err)
	}
	return client.FetchBenchConfigIfChanged(ctx, bench.settings.BenchID, bench.key, d.OS, "")
}

func (d *Daemon) reportTasks(ctx context.Context) {
	if d.Toolchain == nil {
		return
	}
	status := d.Toolchain.Status(ctx)
	if !status.Ready {
		d.say("Tasks: not ready: %s", status.Reason)
		return
	}
	if reason := d.containerBlocker(ctx); reason != "" {
		d.say("Tasks: not ready: %s", reason)
		return
	}
	d.say("Tasks: ready")
}

// containerBlocker says why a daemon that runs tasks in containers can take
// none, or nothing: its container runtime, or the image tasks run in, which the
// running daemon downloads.
func (d *Daemon) containerBlocker(ctx context.Context) string {
	if d.Toolchain.Sandbox == nil {
		return ""
	}
	probe := d.Toolchain.Sandbox.Probe(ctx)
	switch {
	case probe == nil || probe.RunsTasks == nil || !*probe.RunsTasks:
		return ""
	case !probe.Ready && probe.Reason != nil:
		return *probe.Reason
	case d.BaseImage == nil:
		return ""
	}
	held, err := d.BaseImage.HoldsBase(ctx)
	switch {
	case errors.Is(err, sandbox.ErrNoBaseNamed):
		return tasks.MessageBaseNotBuilt
	case err != nil:
		return "The image tasks run in could not be checked"
	case !held:
		return "The image tasks run in is not downloaded yet: the running daemon fetches it, which takes a few minutes"
	}
	return ""
}

func (d *Daemon) reportSampling() {
	if d.BacklogPath == "" {
		return
	}
	d.say("Metrics wait in %s while Dash is unreachable.", d.BacklogPath)
}

func (d *Daemon) reportHeartbeats(bench pairedBench) {
	if d.HooksState.Root == "" {
		return
	}
	d.say("Forwarding heartbeats from %s, reporting as %q.", d.HooksState.Root, d.reporterName(bench.settings.BenchID))
	if _, err := os.Stat(d.HooksState.ServiceMarker()); err == nil {
		d.say("The hooks' own relay is off while the service is installed; heartbeats wait in the outbox for the daemon.")
	}
}

// restartCommand is the install command that starts the service again in the
// mode it is installed in.
func restartCommand(installer *service.Installer) string {
	if installer.Definition.RequiresRoot() {
		return service.HeadlessInstallCommand
	}
	return service.InstallCommand
}

// reportOtherAccountsService mentions in one line a headless service that is
// not this account's, which status never describes as its own.
func (d *Daemon) reportOtherAccountsService() {
	if d.HeadlessService == nil {
		return
	}
	var foreign *service.ForeignServiceError
	err := d.HeadlessService.Conflict()
	if errors.As(err, &foreign) {
		d.say("Another account, %q, has the headless service at %s; it is not this account's.", foreign.Account, foreign.Path)
	} else if err != nil {
		d.say("The headless service file is not readable, so it is not described as this account's: %v.", err)
	}
}

func (d *Daemon) reportService(ctx context.Context) error {
	d.reportOtherAccountsService()
	installer := d.installedService()
	if installer == nil {
		if d.ServiceErr != nil {
			d.say("Service unavailable: %v.", d.ServiceErr)
		}
		return nil
	}
	if !installer.Installed() {
		d.say("Service not installed. Run `bench-daemon install` to start the daemon at boot.")
		return nil
	}
	d.say("Service installed at %s (%s mode). Logs: %s.", installer.Definition.UnitPath(), installer.Definition.Mode(), installer.Definition.LogLocation())
	if installer.Running(ctx) {
		d.say("The service is running.")
		return nil
	}
	d.say("The service is installed but not running, so nothing reads the outbox. Run `%s` to start it; it says what to do if this session cannot.", restartCommand(installer))
	return ErrServiceNotRunning
}
