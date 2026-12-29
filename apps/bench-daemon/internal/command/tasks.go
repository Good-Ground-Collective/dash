package command

import (
	"context"
	"io"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sampling"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const defaultRestartWait = 30 * time.Minute

// taskSupervisor is the Supervisor `run` starts beside the rest, from the
// Daemon's Tasks: connected to Dash as this bench and writing to out. It is nil
// when the Daemon runs no tasks, or when the bench was installed with
// --no-tasks.
func (d *Daemon) taskSupervisor(bench pairedBench, out io.Writer) *tasks.Supervisor {
	if d.Tasks == nil {
		return nil
	}
	if d.Toolchain != nil {
		if record, err := d.Toolchain.Store.Load(); err == nil && !record.Tasks {
			d.say("Tasks are off: this bench was installed with --no-tasks.")
			return nil
		}
	}

	link, err := d.taskLink(bench)
	if err != nil {
		d.say("Tasks are off: %v", err)
		return nil
	}

	supervisor := d.Tasks.Clone()
	supervisor.Link = link
	supervisor.Out = out
	supervisor.Busy = d.taskBusy
	return supervisor
}

// taskLink is the connection of the task supervisor to Dash as this bench.
func (d *Daemon) taskLink(bench pairedBench) (benchLink, error) {
	client, err := dash.New(bench.settings.APIURL, d.benchHTTPClient(bench))
	if err != nil {
		return benchLink{}, err
	}
	return benchLink{daemon: d, client: client, benchID: bench.settings.BenchID}, nil
}

// supervisedHost describes the bench as host does, except that the tasks field
// says the bench is not ready, and why, while the task supervisor has a reason
// of its own, such as Dash refusing the bench tasks. With no supervisor it
// gives off, why the build runs no tasks, and when that is empty too it gives no
// reason. A bench with a reason or with no supervisor is never said to run
// personal tasks.
type supervisedHost struct {
	host       sampling.Host
	supervisor *tasks.Supervisor
	off        string
}

func (h supervisedHost) Info(ctx context.Context) (standards.BenchInfoV1Payload, error) {
	info, err := h.host.Info(ctx)
	if err != nil {
		return info, err
	}
	reason := h.off
	if h.supervisor != nil {
		reason = h.supervisor.Reason(ctx)
	}
	if reason == "" {
		if h.supervisor == nil {
			info.Tasks = withoutPersonal(info.Tasks)
		}
		return info, nil
	}
	var tasksField standards.BenchInfoV1PayloadTasks
	if claimed := withoutPersonal(info.Tasks); claimed != nil {
		tasksField = *claimed
	}
	tasksField.Ready = false
	tasksField.Reason = &reason
	info.Tasks = &tasksField
	return info, nil
}

// withoutPersonal answers a copy of the tasks field that does not say the bench
// runs personal tasks, or the field itself when it never did.
func withoutPersonal(field *standards.BenchInfoV1PayloadTasks) *standards.BenchInfoV1PayloadTasks {
	if field == nil || field.Personal == nil {
		return field
	}
	denied := *field
	denied.Personal = new(false)
	return &denied
}

// stopWhenIdle calls stop once no task is running, or after the Daemon's
// restart wait, 30 minutes unless RestartWait says otherwise, so a restart
// never kills a task halfway when it can wait. It stops at once when ctx ends.
func (d *Daemon) stopWhenIdle(ctx context.Context, stop func()) {
	if d.taskBusy != nil {
		if running := d.taskBusy.Running(); running > 0 {
			d.say("Waiting for running tasks to end before restarting (slots held: %d).", running)
			if !d.taskBusy.WaitIdle(ctx, d.restartWait()) && ctx.Err() == nil {
				d.say("Tasks were still running after %s, restarting anyway.", d.restartWait())
			}
		}
	}
	stop()
}

func (d *Daemon) restartWait() time.Duration {
	if d.RestartWait == 0 {
		return defaultRestartWait
	}
	return d.RestartWait
}
