package sandbox

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"strings"
	"unicode"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
)

const (
	noNetwork       = "none"
	maxFolderStderr = 512
)

// ErrTooMuchOutput is matched when a script run in a folder printed more than
// it may.
var ErrTooMuchOutput = errors.New("the container printed more than it may")

// FolderRun is one run of a script of the daemon's own over a task's folder.
type FolderRun struct {
	TaskID  string
	ClaimID string
	// Name tells the run apart from the task's other containers.
	Name string
	// Dir is the task's folder, the only thing of this machine the script sees.
	Dir string
	// Script is node source. Its first argument is the path of Dir where it
	// runs, and Args follow.
	Script string
	Args   []string
	// Output takes what the script prints, at most MaxOutput bytes of it.
	Output    io.Writer
	MaxOutput int64
}

// RunInFolder runs the script in a container of the base image that has no
// network, no capability, the bench's caps and only the task's folder, so that
// nothing the folder holds reaches this machine. Every container of the task is
// removed first, so nothing of it still writes to the folder, and again when
// the run ends, however it ends. The run ends with ctx.
func (b *Builder) RunInFolder(ctx context.Context, run FolderRun) (err error) {
	if err := b.Remove(ctx, run.TaskID); err != nil {
		return fmt.Errorf("remove what still runs for the task: %w", err)
	}
	defer func() {
		if removeErr := b.Remove(context.WithoutCancel(ctx), run.TaskID); removeErr != nil {
			err = errors.Join(err, removeErr)
		}
	}()

	id, err := b.createFolderContainer(ctx, run)
	if err != nil {
		return err
	}
	return b.follow(ctx, id, run)
}

func (b *Builder) createFolderContainer(ctx context.Context, run FolderRun) (string, error) {
	base, err := b.base(ctx)
	if err != nil {
		return "", err
	}
	caps, err := b.Caps()
	if err != nil {
		return "", fmt.Errorf("read the bench's caps: %w", err)
	}
	limits, err := caps.limits(ctx, b.Engine)
	if err != nil {
		return "", err
	}

	spec := docker.ContainerSpec{
		Name:       networkName(run.TaskID) + ".git." + run.Name,
		Image:      base.ID,
		Entrypoint: []string{"node"},
		Command:    append([]string{"-e", run.Script, "--", TaskMount}, run.Args...),
		User:       fmt.Sprintf("%d:%d", os.Getuid(), os.Getgid()),
		WorkingDir: "/",
		Network:    noNetwork,
		Mounts:     []docker.Mount{{Type: docker.BindMount, Source: run.Dir, Target: TaskMount}},
		Limits:     limits,
	}
	spec.Labels = b.containerLabels(run.TaskID, run.ClaimID, spec.Name)
	if err := b.Records.RecordContainer(run.TaskID, spec.Name); err != nil {
		return "", fmt.Errorf("record the container: %w", err)
	}
	created, err := b.createContainer(context.WithoutCancel(ctx), spec)
	if err != nil {
		return "", fmt.Errorf("create the container: %w", err)
	}
	if limitDiscarded(created.Warnings) {
		return "", errors.New("the container engine discarded a resource limit, so nothing was run")
	}
	return created.ID, ctx.Err()
}

// createContainer creates a task's container. One refused over a mount shows
// that what the last test of the folders found no longer holds.
func (b *Builder) createContainer(ctx context.Context, spec docker.ContainerSpec) (docker.Created, error) {
	created, err := b.Engine.CreateContainer(ctx, spec)
	if errors.Is(err, docker.ErrMount) {
		b.ForgetFolders()
	}
	return created, err
}

// follow starts the container and takes its output until it ends.
func (b *Builder) follow(ctx context.Context, id string, run FolderRun) error {
	stream, err := b.Engine.AttachContainer(ctx, id)
	if err != nil {
		return fmt.Errorf("attach to the container: %w", err)
	}
	defer func() { _ = stream.Close() }()
	if err := b.Engine.StartContainer(ctx, id); err != nil {
		return fmt.Errorf("start the container: %w", err)
	}

	output := &limitedOutput{to: run.Output, left: run.MaxOutput}
	said := &tail{}
	copyErr := stream.CopyOutput(output, said)
	switch {
	case output.exceeded:
		return ErrTooMuchOutput
	case ctx.Err() != nil:
		return ctx.Err()
	case copyErr != nil:
		return fmt.Errorf("read the container's output: %w", copyErr)
	}

	code, err := b.Engine.WaitContainer(ctx, id)
	if err != nil {
		return fmt.Errorf("wait for the container: %w", err)
	}
	if code != 0 {
		return fmt.Errorf("the container exited with code %d: %s", code, said.line())
	}
	return nil
}

// limitedOutput writes at most left bytes to to, and fails on more.
type limitedOutput struct {
	to       io.Writer
	left     int64
	exceeded bool
}

// Write implements io.Writer.
func (o *limitedOutput) Write(p []byte) (int, error) {
	if int64(len(p)) > o.left {
		o.exceeded = true
		return 0, ErrTooMuchOutput
	}
	o.left -= int64(len(p))
	return o.to.Write(p)
}

// tail keeps the end of what is written to it.
type tail struct{ kept []byte }

// Write implements io.Writer.
func (t *tail) Write(p []byte) (int, error) {
	t.kept = append(t.kept, p[max(0, len(p)-maxFolderStderr):]...)
	t.kept = t.kept[max(0, len(t.kept)-maxFolderStderr):]
	return len(p), nil
}

// line is what was kept as one line of printable text, since the folder's
// content can be in it.
func (t *tail) line() string {
	printable := strings.Map(func(r rune) rune {
		if unicode.IsPrint(r) {
			return r
		}
		return ' '
	}, strings.ToValidUTF8(string(t.kept), " "))
	return strings.Join(strings.Fields(printable), " ")
}
