package sandbox

import (
	"bytes"
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"os"
	"path"
	"path/filepath"
	"strings"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/toolchain"
)

const (
	sentName      = "sent"
	answerName    = "answer"
	testMountRoot = "/mnt/dash-mount-test"

	testCreateLimit  = 30 * time.Second
	testCleanupLimit = 15 * time.Second
	// shellFailure is the lowest exit code that says the script did not run to
	// its end, as when the container was killed.
	shellFailure = 126

	// readBackScript takes pairs of files. It prints what the first of each
	// holds and, when the second is named, writes that there for the bench's
	// user alone, as a run's own files are.
	readBackScript = `umask 077
while [ "$#" -gt 1 ]; do
  value=$(cat "$1") && printf '%s\n' "$value"
  if [ -n "$2" ]; then printf '%s\n' "$value" > "$2"; fi
  shift 2
done`
)

// testFolders mounts a new test folder from each shared place into one
// container, which reads back what was written there and, where tasks write,
// writes it again for the daemon to read.
func (b *Builder) testFolders(ctx context.Context, image string) error {
	probes := make([]probeFolder, 0, len(b.Folders))
	defer func() {
		for _, probe := range probes {
			probe.remove()
		}
	}()
	for _, shared := range b.Folders {
		probe, err := newProbeFolder(shared)
		if err != nil {
			return fmt.Errorf("%w: %w", toolchain.ErrNoTestFolder, err)
		}
		probes = append(probes, probe)
		if err := os.WriteFile(probe.sent(), []byte(probe.value+"\n"), 0o600); err != nil {
			return fmt.Errorf("%w: %w", toolchain.ErrNoTestFolder, err)
		}
	}

	err := b.readInContainer(ctx, image, probes)
	if errors.Is(err, docker.ErrMount) && !allStillWritten(probes) {
		return errUntested
	}
	return err
}

// probeFolder is the folder of one test in one shared place. It is new for each
// test, because an engine may keep what it was first allowed to mount.
type probeFolder struct {
	dir, value string
	readOnly   bool
	remove     func()
}

func newProbeFolder(shared SharedFolder) (probeFolder, error) {
	dir, remove, err := shared.MakeTestFolder()
	if err != nil {
		return probeFolder{}, err
	}
	return probeFolder{dir: dir, value: rand.Text(), readOnly: shared.ReadOnly, remove: remove}, nil
}

func (p probeFolder) sent() string   { return filepath.Join(p.dir, sentName) }
func (p probeFolder) answer() string { return filepath.Join(p.dir, answerName) }

func (p probeFolder) holds(file string) bool {
	content, err := os.ReadFile(file)
	return err == nil && string(bytes.TrimSpace(content)) == p.value
}

// allStillWritten is false when something removed a test file during the test,
// as a start of the daemon does, so that the failure says nothing of the engine.
func allStillWritten(probes []probeFolder) bool {
	for _, probe := range probes {
		if !probe.holds(probe.sent()) {
			return false
		}
	}
	return true
}

// testContainer is the container that reads the test files, as the bench's user
// and with no network. It carries the labels Sweep looks for, so that one left
// by a daemon that was killed is removed by the next.
func (b *Builder) testContainer(image string, probes []probeFolder) docker.ContainerSpec {
	name := "dash-mount-test." + strings.ToLower(rand.Text())
	labels := map[string]string{LabelBenchDaemon: benchDaemonValue}
	if bench := b.bench(); bench != "" {
		labels[LabelBench], labels[LabelLife], labels[LabelContainer] = bench, b.life(), name
	}
	spec := docker.ContainerSpec{
		Name:       name,
		Image:      image,
		Entrypoint: []string{"sh", "-c"},
		Command:    []string{readBackScript, "sh"},
		User:       fmt.Sprintf("%d:%d", os.Getuid(), os.Getgid()),
		Labels:     labels,
		Network:    noNetwork,
		Unlogged:   true,
	}
	for i, probe := range probes {
		target := path.Join(testMountRoot, fmt.Sprint(i))
		spec.Mounts = append(spec.Mounts, docker.Mount{Type: docker.BindMount, Source: probe.dir, Target: target, ReadOnly: probe.readOnly})
		answer := ""
		if !probe.readOnly {
			answer = path.Join(target, answerName)
		}
		spec.Command = append(spec.Command, path.Join(target, sentName), answer)
	}
	return spec
}

// readInContainer runs the test container and compares what it read, and wrote
// back, with what was written. A creation is not cut off by ctx, so that no
// container is made that goes unnoticed, and one that got no answer is removed
// by name in case the engine made it.
func (b *Builder) readInContainer(ctx context.Context, image string, probes []probeFolder) error {
	spec := b.testContainer(image, probes)
	creating, created := context.WithTimeout(context.WithoutCancel(ctx), testCreateLimit)
	defer created()
	container, err := b.Engine.CreateContainer(creating, spec)
	if errors.Is(err, context.DeadlineExceeded) || errors.Is(err, docker.ErrUnavailable) {
		b.removeTestContainer(ctx, spec.Name)
	}
	if err != nil {
		return fmt.Errorf("create the container that tests the folders: %w", err)
	}
	defer b.removeTestContainer(ctx, container.ID)

	output, code, err := b.runToEnd(ctx, container.ID)
	switch {
	case errors.Is(err, docker.ErrNotFound) || errors.Is(err, docker.ErrConflict):
		return errUntested
	case err != nil:
		return fmt.Errorf("run the container that tests the folders: %w", err)
	}

	var want strings.Builder
	answered := true
	for _, probe := range probes {
		want.WriteString(probe.value + "\n")
		answered = answered && (probe.readOnly || probe.holds(probe.answer()))
	}
	switch {
	case output == want.String() && answered:
		return nil
	case code >= shellFailure:
		return errUntested
	}
	return fmt.Errorf("the container did not read and write the bench's folders: %w", docker.ErrMount)
}

// removeTestContainer removes the container even after ctx has ended. One it
// cannot remove is left for the Sweep of the daemon's next start.
func (b *Builder) removeTestContainer(ctx context.Context, container string) {
	cleaning, cancel := context.WithTimeout(context.WithoutCancel(ctx), testCleanupLimit)
	defer cancel()
	_ = gone(cleaning, "the container that tests the folders", func() error { return b.Engine.RemoveContainer(cleaning, container) })
}

func (b *Builder) runToEnd(ctx context.Context, id string) (output string, code int, err error) {
	stream, err := b.Engine.AttachContainer(ctx, id)
	if err != nil {
		return "", 0, err
	}
	defer func() { _ = stream.Close() }()
	if err := b.Engine.StartContainer(ctx, id); err != nil {
		return "", 0, err
	}
	var printed bytes.Buffer
	if err := stream.CopyOutput(&printed, nil); err != nil {
		return "", 0, err
	}
	code, err = b.Engine.WaitContainer(ctx, id)
	return printed.String(), code, err
}
