package toolchain

import (
	"context"
	"errors"
	"slices"
	"strings"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const (
	sandboxProbeLimit   = 5 * time.Second
	maxRuntimeTextRunes = 100

	noRuntimeReason     = "No container runtime: start OrbStack or Docker"
	silentRuntimeReason = "The container runtime is not answering: restart OrbStack or Docker"
	brokenRuntimeReason = "The container runtime answered with an error: restart OrbStack or Docker"
	oldRuntimeReason    = "The container runtime is too old: update OrbStack or Docker"
	newRuntimeReason    = "The container runtime is too new for this bench daemon: update the daemon"
	deniedRuntimeReason = "No access to the container runtime: add this user to the docker group"
	// foreignRuntimeReason is for an engine that only speaks Docker's API, such
	// as Podman, on which a task is not kept off the local network.
	foreignRuntimeReason = "The container runtime is not Docker's own engine: use OrbStack or Docker"
	// rootReason is for a daemon run as root, as whose user no task can run in a
	// container.
	rootReason = "The bench daemon runs as root, so it cannot run tasks in containers: install it as your own user"

	// unseenFoldersReason is for an engine that is not given the bench's
	// folders, or cannot use what it is given of them.
	unseenFoldersReason = "The container runtime can't see the bench's folders: share them with it and run it as the bench's user"

	// untestedFoldersReason is for a bench whose folders no test has yet had a
	// result for.
	untestedFoldersReason = "The bench daemon has not yet checked that the container runtime can see the bench's folders"
	// noTestFolderReason is for a bench on which a test could not be set up.
	noTestFolderReason = "The bench daemon could not make a folder to check the container runtime with: check its state folders and disk"

	// dockerEngine is the part of an engine Docker's own names.
	dockerEngine = "Engine"
)

// ContainerEngine is what says whether the bench can run containers.
type ContainerEngine interface {
	Ping(ctx context.Context) error
	Version(ctx context.Context) (docker.Version, error)
}

var (
	// ErrFoldersUntested is matched while no test of the bench's folders has had
	// a result.
	ErrFoldersUntested = errors.New("the bench's folders have not been tested")
	// ErrNoTestFolder is matched when a folder to test with could not be made.
	ErrNoTestFolder = errors.New("no folder to test the bench's folders with")
)

// MissingImageError is why no folder can be tested and no task taken while the
// engine does not hold the image tasks run in. Reason is a fixed sentence for
// the bench's owner.
type MissingImageError struct{ Reason string }

// Error implements error.
func (*MissingImageError) Error() string {
	return "the container engine does not hold the image tasks run in"
}

// BenchFolders is what says whether a container can use the folders of the
// bench that tasks are given.
type BenchFolders interface {
	// CheckFolders answers docker.ErrMount when a container cannot,
	// ErrFoldersUntested while that is not yet known, and a MissingImageError
	// while there is no image to find out with. It does not wait for a test.
	CheckFolders(ctx context.Context) error
	// ForgetFolders makes the next check test the folders again.
	ForgetFolders()
}

// SandboxCheck asks the container engine whether the bench can run a task in a
// container, for bench.info to report and for the task supervisor to heed. Its
// reasons are fixed sentences, so that bench.info does not change between two
// checks that found the same thing.
type SandboxCheck struct {
	Engine ContainerEngine
	// Folders is asked once the engine is found fit, by a daemon that runs
	// tasks in containers. Nil asks nothing.
	Folders BenchFolders
	// Limit bounds one check. Zero means 5 seconds.
	Limit time.Duration
	// RunsTasks says the daemon runs tasks in containers, which every answer
	// then says, and only Docker's own engine is ready.
	RunsTasks bool
	// AsRoot says the daemon runs as root, so it can run no task in a container.
	AsRoot bool
}

// Probe answers bench.info's tasks.sandbox field.
func (c SandboxCheck) Probe(ctx context.Context) *standards.BenchInfoV1PayloadTasksSandbox {
	sandbox := c.probe(ctx)
	if c.RunsTasks {
		sandbox.RunsTasks = new(true)
	}
	return sandbox
}

func (c SandboxCheck) probe(ctx context.Context) *standards.BenchInfoV1PayloadTasksSandbox {
	if c.RunsTasks && c.AsRoot {
		return notReadySandbox(rootReason, nil)
	}

	ctx, cancel := context.WithTimeout(ctx, c.limit())
	defer cancel()

	if err := c.Engine.Ping(ctx); err != nil {
		return c.unanswered(err)
	}
	version, err := c.Engine.Version(ctx)
	if err != nil {
		return c.unanswered(err)
	}

	found := containerRuntime(version)
	switch err := version.CheckAPI(); {
	case errors.Is(err, docker.ErrEngineTooOld):
		return notReadySandbox(oldRuntimeReason, found)
	case errors.Is(err, docker.ErrEngineTooNew):
		return notReadySandbox(newRuntimeReason, found)
	case c.RunsTasks && !slices.Contains(version.Components, dockerEngine):
		return notReadySandbox(foreignRuntimeReason, found)
	default:
		return c.probeFolders(ctx, found)
	}
}

// unanswered is the answer for an engine that could not be asked, after which
// what the test of the folders found is no longer trusted: the next engine to
// answer may be set up differently.
func (c SandboxCheck) unanswered(err error) *standards.BenchInfoV1PayloadTasksSandbox {
	if c.Folders != nil {
		c.Folders.ForgetFolders()
	}
	return notReadySandbox(unansweredReason(err), nil)
}

func (c SandboxCheck) probeFolders(ctx context.Context, found *standards.BenchInfoV1PayloadTasksSandboxRuntime) *standards.BenchInfoV1PayloadTasksSandbox {
	ready := &standards.BenchInfoV1PayloadTasksSandbox{Ready: true, Runtime: found}
	if !c.RunsTasks || c.Folders == nil {
		return ready
	}

	err := c.Folders.CheckFolders(ctx)
	var missing *MissingImageError
	switch {
	case err == nil:
		return ready
	case errors.As(err, &missing):
		return notReadySandbox(missing.Reason, found)
	case errors.Is(err, docker.ErrMount):
		return notReadySandbox(unseenFoldersReason, found)
	case errors.Is(err, ErrFoldersUntested):
		return notReadySandbox(untestedFoldersReason, found)
	case errors.Is(err, ErrNoTestFolder):
		return notReadySandbox(noTestFolderReason, found)
	}
	return notReadySandbox(unansweredReason(err), found)
}

// Blocker says the bench takes no tasks while it cannot run containers.
func (c SandboxCheck) Blocker(ctx context.Context) (reason string, blocked bool) {
	sandbox := c.Probe(ctx)
	if sandbox.Ready {
		return "", false
	}
	return *sandbox.Reason, true
}

func (c SandboxCheck) limit() time.Duration {
	if c.Limit == 0 {
		return sandboxProbeLimit
	}
	return c.Limit
}

func notReadySandbox(reason string, found *standards.BenchInfoV1PayloadTasksSandboxRuntime) *standards.BenchInfoV1PayloadTasksSandbox {
	return &standards.BenchInfoV1PayloadTasksSandbox{Ready: false, Reason: &reason, Runtime: found}
}

func unansweredReason(err error) string {
	switch {
	case errors.Is(err, docker.ErrPermissionDenied):
		return deniedRuntimeReason
	case errors.Is(err, context.DeadlineExceeded):
		return silentRuntimeReason
	case errors.Is(err, docker.ErrUnavailable):
		return noRuntimeReason
	default:
		return brokenRuntimeReason
	}
}

// containerRuntime names the product the engine is part of, or answers nil for
// an engine that gives no version.
func containerRuntime(version docker.Version) *standards.BenchInfoV1PayloadTasksSandboxRuntime {
	if version.Engine == "" {
		return nil
	}
	name := "Docker Engine"
	switch {
	case strings.Contains(strings.ToLower(version.KernelVersion), "orbstack"):
		name = "OrbStack"
	case strings.HasPrefix(version.Platform, "Docker Desktop"):
		name = "Docker Desktop"
	}
	return &standards.BenchInfoV1PayloadTasksSandboxRuntime{Name: name, Version: truncateRunes(version.Engine, maxRuntimeTextRunes)}
}
