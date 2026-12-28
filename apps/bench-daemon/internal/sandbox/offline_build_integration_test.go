package sandbox_test

import (
	"context"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// loopbackOnly fails a build step that has a network.
const loopbackOnly = `test "$(ls /sys/class/net)" = lo`

func TestCutOffBuildAgainstARealEngine(t *testing.T) {
	engine, _ := realEngine(t)
	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Minute)
	defer cancel()

	image := probeImage(ctx, t, engine)
	dir := repository(t, map[string]string{
		standards.StackFilePath: "dockerfile: Dockerfile\n",
		"Dockerfile": "FROM node:24-alpine\nRUN " + loopbackOnly + " && echo " + engine.mark +
			"\nRUN --network=default " + loopbackOnly + "\n",
	})
	builder := &sandbox.Builder{
		Engine:           engine,
		Records:          &fakeRecorder{log: &journal{}},
		Caps:             func() (sandbox.Caps, error) { return sandbox.Caps{CPUs: 1, MemoryBytes: 512 << 20, PIDs: 256}, nil },
		Version:          "dev",
		DevelopmentImage: image,
	}
	asked := sandbox.Request{TaskID: engine.mark + "-cut", ClaimID: "claim-1", Repository: "dash-test/cut", Dir: dir, Boxed: true, ReusedFolder: true}

	stack, err := builder.Build(ctx, asked)
	if err != nil {
		t.Fatalf("Build() failed: %v", err)
	}
	if err := stack.Remove(ctx); err != nil {
		t.Fatalf("Remove() failed: %v", err)
	}
}
