package sandbox

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/selfupdate"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/toolchain"
)

const (
	baseRepository = "ghcr.io/good-ground-collective/dash-bench-sandbox"
	baseTagPrefix  = "bench-daemon-v"

	// DevelopmentImageVariable names the base image of a development build of
	// the daemon, which has no released one. A release build ignores it.
	DevelopmentImageVariable = "BENCH_DAEMON_SANDBOX_IMAGE"

	// MessageBaseNotBuilt says why a development build that was given no base
	// image takes no tasks.
	MessageBaseNotBuilt = "This development build has no image to run tasks in: set " + DevelopmentImageVariable
)

// The reasons a bench whose engine does not hold the base image takes no tasks.
var (
	errBaseNotBuilt    = &toolchain.MissingImageError{Reason: MessageBaseNotBuilt}
	errBaseDownloading = &toolchain.MissingImageError{Reason: "Downloading the image tasks run in, which takes a few minutes"}
	errBaseFailed      = &toolchain.MissingImageError{Reason: "The image tasks run in cannot be had yet, trying again"}
)

// EnsureBase makes sure the engine holds the Dash base image of this daemon,
// pulling it when it does not. An image that cannot be had is
// ErrBaseUnavailable.
func (b *Builder) EnsureBase(ctx context.Context) error {
	_, err := b.base(ctx)
	if ctx.Err() == nil {
		b.fetchFailed.Store(err != nil)
	}
	return err
}

// HoldsBase says whether the engine has the base image already, without
// pulling it.
func (b *Builder) HoldsBase(ctx context.Context) (bool, error) {
	ref, err := b.baseReference()
	if err != nil {
		return false, err
	}
	_, err = b.heldBase(ctx, ref)
	if errors.Is(err, docker.ErrNotFound) {
		return false, nil
	}
	return err == nil, err
}

// BaseBlocker says why the bench takes no tasks while the engine does not hold
// the base image.
func (b *Builder) BaseBlocker(ctx context.Context) (reason string, blocked bool) {
	held, err := b.HoldsBase(ctx)
	switch {
	case held:
		return "", false
	case errors.Is(err, ErrNoBaseNamed):
		return errBaseNotBuilt.Reason, true
	case err != nil:
		return errBaseFailed.Reason, true
	}
	return b.missingBase().Reason, true
}

// missingBase is why the engine does not hold the base image: the last try at
// fetching it failed, or one is under way or about to be.
func (b *Builder) missingBase() *toolchain.MissingImageError {
	if b.fetchFailed.Load() {
		return errBaseFailed
	}
	return errBaseDownloading
}

// heldBase answers the base image, which ref names, if the engine holds it. An
// engine without it is not known to be the one the folders were last tested
// on, so they are tested again once it has the image.
func (b *Builder) heldBase(ctx context.Context, ref string) (docker.Image, error) {
	image, err := b.Engine.InspectImage(ctx, ref)
	if errors.Is(err, docker.ErrNotFound) {
		b.ForgetFolders()
	}
	return image, err
}

// baseReference is the image of this daemon's release, or for a development
// build the one its environment names.
func (b *Builder) baseReference() (string, error) {
	if _, release := selfupdate.ParseVersion(b.Version); release {
		return baseRepository + ":" + baseTagPrefix + strings.TrimPrefix(b.Version, "v"), nil
	}
	if b.DevelopmentImage == "" {
		return "", fmt.Errorf("%w: %w, so set %s to an image", ErrBaseUnavailable, ErrNoBaseNamed, DevelopmentImageVariable)
	}
	return withTag(b.DevelopmentImage), nil
}

// base answers the base image. A published tag never changes, so one that is
// here is used as it is. One that is not is pulled by one caller at a time.
func (b *Builder) base(ctx context.Context) (docker.Image, error) {
	ref, err := b.baseReference()
	if err != nil {
		return docker.Image{}, err
	}

	held, err := b.heldBase(ctx, ref)
	if errors.Is(err, docker.ErrNotFound) {
		unlock, lockErr := b.builds.lock(ctx, ref)
		if lockErr != nil {
			return docker.Image{}, lockErr
		}
		defer unlock()
		held, err = b.heldBase(ctx, ref)
	}
	if err == nil {
		return held, nil
	}
	if !errors.Is(err, docker.ErrNotFound) {
		return docker.Image{}, fmt.Errorf("look for the image %s: %w", ref, err)
	}

	if err := b.Engine.PullImage(ctx, ref, nil); err != nil {
		if engineFault(err) {
			return docker.Image{}, fmt.Errorf("pull the image %s: %w", ref, err)
		}
		return docker.Image{}, fmt.Errorf("%w: %s: %w", ErrBaseUnavailable, ref, err)
	}
	b.notePulled(ref)
	return b.Engine.InspectImage(ctx, ref)
}

// namesBase says whether ref names the Dash base repository, with any tag, a
// digest or neither.
func namesBase(ref string) bool {
	name, _, _ := strings.Cut(ref, "@")
	if colon := strings.LastIndex(name, ":"); colon > strings.LastIndex(name, "/") {
		name = name[:colon]
	}
	return strings.EqualFold(name, baseRepository)
}

// withTag is ref with the latest tag when it names neither a tag nor a digest,
// which a pull needs.
func withTag(ref string) string {
	if strings.Contains(ref, "@") || strings.LastIndex(ref, ":") > strings.LastIndex(ref, "/") {
		return ref
	}
	return ref + ":latest"
}
