package sandbox_test

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"slices"
	"strings"
	"testing"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
)

// printingEngine is a fakeEngine whose containers print and exit as set.
type printingEngine struct {
	*fakeEngine

	stdout, stderr string
	code           int
}

func (e *printingEngine) AttachContainer(context.Context, string) (docker.Stream, error) {
	return &printedStream{engine: e}, nil
}

func (e *printingEngine) WaitContainer(context.Context, string) (int, error) { return e.code, nil }

type printedStream struct {
	docker.Stream

	engine *printingEngine
}

func (s *printedStream) CopyOutput(stdout, stderr io.Writer) error {
	for _, part := range []struct {
		to   io.Writer
		said string
	}{{stderr, s.engine.stderr}, {stdout, s.engine.stdout}} {
		if _, err := io.Copy(part.to, strings.NewReader(part.said)); err != nil {
			return &docker.Error{Op: "read container output", Message: "the output could not be written"}
		}
	}
	return nil
}

func (s *printedStream) Close() error { return nil }

func folderRunner(t *testing.T) (*sandbox.Builder, *printingEngine) {
	t.Helper()

	log := &journal{}
	engine := &printingEngine{fakeEngine: newFakeEngine(log), stdout: "said"}
	engine.hold(developmentImage, nil)
	return &sandbox.Builder{
		Engine:           engine,
		Records:          &fakeRecorder{log: log},
		Caps:             func() (sandbox.Caps, error) { return sandbox.Caps{CPUs: 1, MemoryBytes: 512 << 20, PIDs: 256}, nil },
		Version:          "dev",
		DevelopmentImage: developmentImage,
	}, engine
}

func folderRun(output io.Writer) sandbox.FolderRun {
	return sandbox.FolderRun{
		TaskID: "task-1", ClaimID: "claim-1", Name: "save", Dir: "/the/folder", Script: "script", Args: []string{"-x"},
		Output: output, MaxOutput: 4,
	}
}

func TestRunInFolderGivesTheContainerOnlyTheFolder(t *testing.T) {
	builder, engine := folderRunner(t)
	var output bytes.Buffer

	if err := builder.RunInFolder(t.Context(), folderRun(&output)); err != nil {
		t.Fatalf("RunInFolder() failed: %v", err)
	}

	const name = "dash-task-task-1.git.save"
	want := docker.ContainerSpec{
		Name:       name,
		Image:      "sha256:" + strings.Repeat("0", 63) + "1",
		Entrypoint: []string{"node"},
		Command:    []string{"-e", "script", "--", "/workspace", "-x"},
		User:       fmt.Sprintf("%d:%d", os.Getuid(), os.Getgid()),
		WorkingDir: "/",
		Labels:     map[string]string{sandbox.LabelBenchDaemon: "1", sandbox.LabelTaskID: "task-1", sandbox.LabelClaimID: "claim-1"},
		Network:    "none",
		Mounts:     []docker.Mount{{Type: docker.BindMount, Source: "/the/folder", Target: "/workspace"}},
		Limits:     docker.Limits{NanoCPUs: 1e9, MemoryBytes: 512 << 20, PIDs: 256},
	}
	if diff := cmp.Diff(want, engine.spec(t, name)); diff != "" {
		t.Errorf("container (-want +got):\n%s", diff)
	}
	events := engine.log.all()
	if recorded, created := slices.Index(events, "record container "+name), slices.Index(events, "create container "+name); recorded < 0 || recorded > created {
		t.Errorf("events = %v, want the container recorded before it is created", events)
	}
	if output.String() != "said" {
		t.Errorf("output = %q, want said", output.String())
	}
	wantNothingLeft(t, engine.fakeEngine)
}

func TestRunInFolderFailsAndLeavesNothing(t *testing.T) {
	cases := map[string]struct {
		broken func(e *printingEngine)
		want   string
	}{
		"the script fails, saying hostile things": {
			func(e *printingEngine) { e.code, e.stderr = 1, "one\n\x1b[31mtwo\x00" },
			"the container exited with code 1: one [31mtwo",
		},
		"the output is too long": {func(e *printingEngine) { e.stdout = "too long" }, sandbox.ErrTooMuchOutput.Error()},
		"a limit is discarded": {
			func(e *printingEngine) { e.warnings = []string{"Your kernel does not support it. Limit discarded."} },
			"discarded a resource limit",
		},
		"the engine refuses the container": {func(e *printingEngine) { e.createErr = docker.ErrUnavailable }, "create the container"},
	}
	for name, test := range cases {
		t.Run(name, func(t *testing.T) {
			builder, engine := folderRunner(t)
			test.broken(engine)

			err := builder.RunInFolder(t.Context(), folderRun(io.Discard))

			if err == nil || !strings.Contains(err.Error(), test.want) {
				t.Errorf("RunInFolder() = %v, want %q", err, test.want)
			}
			wantNothingLeft(t, engine.fakeEngine)
		})
	}
}

func TestRunInFolderFailsWhenTheContainerCannotBeRemoved(t *testing.T) {
	builder, engine := folderRunner(t)
	stuck := errors.New("the engine will not remove it")
	engine.removeErr = stuck
	err := builder.RunInFolder(t.Context(), folderRun(io.Discard))

	if !errors.Is(err, stuck) {
		t.Errorf("RunInFolder() = %v, want the removal's failure", err)
	}
}
