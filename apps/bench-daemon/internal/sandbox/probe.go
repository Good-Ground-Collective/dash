package sandbox

import (
	"context"
	"errors"
	"strconv"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const exited = "exited"

// probeScript connects to the host and port it is given until that succeeds.
const probeScript = `const net = require('node:net');
const [host, port] = process.argv.slice(1);
const attempt = () => {
  const socket = net.connect({ host, port: Number(port) });
  let over = false;
  const retry = () => {
    if (over) return;
    over = true;
    socket.destroy();
    setTimeout(attempt, 250);
  };
  socket.setTimeout(2000, retry);
  socket.on('error', retry);
  socket.once('connect', () => process.exit(0));
};
attempt();
`

// awaitPort waits until a container of the base image on the task's network can
// connect to the service's port, which works whatever the service's image
// holds. It answers the probe's ID when one was left behind.
func (s *Stack) awaitPort(ctx context.Context, service standards.StackService, id string) (string, error) {
	base, err := s.builder.base(ctx, "")
	if err != nil {
		return "", imageFailure("the port of service "+service.Name+" cannot be probed", err)
	}
	probe, err := s.run(ctx, service.Name, docker.ContainerSpec{
		Name:       probeContainerName(s.taskID, service.Name),
		Image:      base.ID,
		Entrypoint: []string{"node"},
		Command:    []string{"-e", probeScript, service.Name, strconv.Itoa(service.Port)},
	})
	if err != nil {
		return probe, err
	}

	for {
		if _, err := s.running(ctx, service.Name, id); err != nil {
			return probe, err
		}
		state, err := s.builder.Engine.InspectContainer(ctx, probe)
		if err != nil {
			return probe, serviceFailure(service.Name, "could not be probed", err)
		}
		if state.Status == exited && state.ExitCode != 0 {
			return probe, serviceFailure(service.Name, "could not be probed: the probe failed", nil)
		}
		if state.Status == exited {
			err := s.builder.Engine.RemoveContainer(ctx, probe)
			if err != nil && !errors.Is(err, docker.ErrNotFound) {
				return probe, serviceFailure(service.Name, "was healthy, but its probe could not be removed", err)
			}
			return "", nil
		}
		if err := pause(ctx, s.builder.healthPoll()); err != nil {
			return probe, err
		}
	}
}
