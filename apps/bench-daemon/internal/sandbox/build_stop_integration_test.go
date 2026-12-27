package sandbox_test

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"net/http"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const (
	// stubbornStep ignores the signals that ask it to stop, and ends by itself
	// long after the test has given up on it.
	stubbornStep = `for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(signal, () => {}); setTimeout(() => {}, 240000); // %s`

	// watchScript exits 0 once a process whose command line holds MARKER is
	// there, or is not, as WANTED says, and 1 when that has not come in time.
	watchScript = `const fs = require('node:fs');
const holdsMarker = (pid) => {
  try {
    return fs.readFileSync('/proc/' + pid + '/cmdline', 'utf8').includes(process.env.MARKER);
  } catch {
    return false;
  }
};
const look = () => {
  const running = fs.readdirSync('/proc').filter((name) => /^\d+$/.test(name)).some(holdsMarker);
  if (running === (process.env.WANTED === 'running')) process.exit(0);
};
setTimeout(() => process.exit(1), Number(process.env.SECONDS) * 1000);
setInterval(look, 50);
look();`
)

// watchStep starts a container that sees every process of the engine's machine,
// and answers a function that waits until it has seen the step marked marker
// running, or gone.
func watchStep(t *testing.T, engine *markedEngine, socket, marker, wanted string, limit time.Duration) func() error {
	t.Helper()

	var created docker.Created
	name := engine.rename("watch-" + wanted + "-" + marker)
	askEngine(t, socket, http.MethodPost, "/containers/create?name="+name, map[string]any{
		"Image":      developmentImage,
		"Entrypoint": []string{"node", "-e", watchScript},
		"Env":        []string{"MARKER=" + marker, "WANTED=" + wanted, fmt.Sprintf("SECONDS=%d", int(limit.Seconds()))},
		"Labels":     engine.labelled(nil),
		"HostConfig": map[string]any{"PidMode": "host", "NetworkMode": "none"},
	}, &created)
	if err := engine.StartContainer(t.Context(), created.ID); err != nil {
		t.Fatalf("start the watch for a step %s: %v", wanted, err)
	}
	return func() error {
		code, err := engine.WaitContainer(t.Context(), created.ID)
		if err != nil {
			return err
		}
		if code != 0 {
			return fmt.Errorf("the step was not seen %s within %s (exit %d)", wanted, limit, code)
		}
		return nil
	}
}

func TestStoppingABuildEndsItsStepAgainstARealEngine(t *testing.T) {
	cases := []struct {
		name string
		// limit is the build limit, or 0 when the caller cancels.
		limit time.Duration
		check func(t *testing.T, err error)
	}{
		{"when the task is cancelled", 0, func(t *testing.T, err error) {
			if wantCode(t, err, ""); !errors.Is(err, context.Canceled) {
				t.Errorf("Build() = %v, want the cancel", err)
			}
		}},
		{"when the build passes its limit", 20 * time.Second, func(t *testing.T, err error) {
			wantCode(t, err, sandbox.CodeImageFailed)
		}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			engine, socket := realEngine(t)
			marker := rand.Text()
			step := fmt.Sprintf(stubbornStep, marker)
			dir := repository(t, map[string]string{
				standards.StackFilePath: "dockerfile: Dockerfile\n",
				"Dockerfile":            fmt.Sprintf("FROM ghcr.io/good-ground-collective/dash-bench-sandbox\nRUN [\"node\", \"-e\", %q]\n", step),
			})
			builder := &sandbox.Builder{
				Engine:           engine,
				Records:          &fakeRecorder{log: &journal{}},
				Caps:             func() (sandbox.Caps, error) { return sandbox.Caps{CPUs: 1, MemoryBytes: 512 << 20, PIDs: 256}, nil },
				Version:          "dev",
				DevelopmentImage: developmentImage,
				BuildLimit:       tc.limit,
			}
			ctx, cancel := context.WithCancel(t.Context())
			defer cancel()

			seenRunning := watchStep(t, engine, socket, marker, "running", time.Minute)
			built := make(chan error, 1)
			go func() {
				_, err := builder.Build(ctx, sandbox.Request{TaskID: engine.mark + "-stop", ClaimID: "claim-1", Repository: "dash-test/stop", Dir: dir})
				built <- err
			}()
			if err := seenRunning(); err != nil {
				cancel()
				t.Fatalf("%v; Build() = %v", err, <-built)
			}
			if tc.limit == 0 {
				cancel()
			}

			tc.check(t, <-built)
			if err := watchStep(t, engine, socket, marker, "gone", 30*time.Second)(); err != nil {
				t.Error(err)
			}
		})
	}
}
