package sandbox

import (
	"context"
	"errors"
	"fmt"
)

// prepareDockerfile substitutes the base and puts every image the Dockerfile
// names into the engine. Each but the base is pulled even when it is here, so
// that an image which only this machine holds is not read by naming it. For a
// build without a network, what the engine would fetch itself is refused.
func (b *Builder) prepareDockerfile(ctx context.Context, source []byte, offline bool) ([]byte, error) {
	base, err := b.baseReference()
	if err != nil {
		return nil, imageFailure("the image cannot be built", err)
	}
	engine, err := b.Engine.Version(ctx)
	if err != nil {
		return nil, fmt.Errorf("ask the engine its platform: %w", err)
	}
	plan, err := planDockerfile(source, base, engine.OS+"/"+engine.Arch)
	if err != nil {
		return nil, imageFailure("the Dockerfile cannot be built", err)
	}
	if offline {
		if err := checkFetchesNothing(plan.content); err != nil {
			return nil, imageFailure("the Dockerfile cannot be built", err)
		}
	}

	if plan.usesBase {
		if _, err := b.base(ctx); err != nil {
			return nil, imageFailure("the sandbox image could not be had", err)
		}
	}
	for _, image := range plan.images {
		if err := b.pullNamed(ctx, image, offline); err != nil {
			return nil, imageFailure("the image "+image+" the Dockerfile names could not be had", err)
		}
	}
	return plan.content, nil
}

func (b *Builder) pullNamed(ctx context.Context, ref string, offline bool) error {
	if err := b.Engine.PullImage(ctx, ref, nil); err != nil {
		return err
	}
	held, err := b.Engine.InspectImage(ctx, ref)
	if err != nil {
		return err
	}
	if offline {
		if err := checkTriggersFetchNothing(held.OnBuild); err != nil {
			return err
		}
	}
	return checkTriggers(held.OnBuild)
}

// checkTriggers refuses an image whose own ONBUILD instructions read from an
// image or a stage, which would reach an image nothing pulled. The engine reads
// them of every image a build uses, not only of one a stage starts from.
func checkTriggers(triggers []string) error {
	for _, text := range triggers {
		command, err := readTrigger(text)
		if err != nil {
			return fmt.Errorf("its ONBUILD instructions are not supported: %w", err)
		}
		if len(sources(command)) > 0 {
			return errors.New("its ONBUILD instructions read from another image, which is not supported")
		}
	}
	return nil
}
