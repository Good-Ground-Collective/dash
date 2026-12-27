package docker

import (
	"cmp"
	"context"
	"net/http"
	"net/url"
	"sync"
	"time"
)

const (
	defaultBuildCancelLimit = 10 * time.Second
	buildCancelPause        = 100 * time.Millisecond
)

// followBuild is follow for the build the engine knows as id. The engine runs a
// build's step to its end even when nobody waits for the answer. So when ctx
// ends, the request is kept open while the engine is told to cancel the build,
// and is dropped only if the build does not end within BuildCancelLimit. A
// request whose context is still being sent ends at once, and has started no
// step.
func (c *Client) followBuild(ctx context.Context, id string, build request, progress func(Progress), read func(progressLine), finished func() bool) error {
	if ctx.Err() != nil {
		return build.transportFailure(ctx, ctx.Err())
	}

	open, drop := context.WithCancel(context.WithoutCancel(ctx))
	defer drop()
	running, ended := context.WithCancel(open)
	defer ended()
	var canceller sync.WaitGroup
	canceller.Go(func() {
		select {
		case <-running.Done():
		case <-ctx.Done():
			c.cancelBuild(running, id)
			drop()
		}
	})

	err := c.follow(open, build, progress, read, finished)
	ended()
	canceller.Wait()

	if err != nil && ctx.Err() != nil {
		return build.transportFailure(ctx, ctx.Err())
	}
	return err
}

// cancelBuild asks the engine to cancel a build until running ends or the time
// for it is up. It asks again because the engine accepts, and forgets, a cancel
// of a build it has not registered yet.
func (c *Client) cancelBuild(running context.Context, id string) {
	ctx, cancel := context.WithTimeout(running, cmp.Or(c.BuildCancelLimit, defaultBuildCancelLimit))
	defer cancel()
	pause := time.NewTicker(buildCancelPause)
	defer pause.Stop()

	asked := request{op: "cancel build", method: http.MethodPost, path: "/build/cancel", query: url.Values{"id": {id}}}
	for ctx.Err() == nil {
		_ = c.exchange(ctx, asked, nil)
		select {
		case <-pause.C:
		case <-ctx.Done():
		}
	}
}
