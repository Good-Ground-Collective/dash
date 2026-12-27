package sandbox

import (
	"context"
	"fmt"
	"strings"

	"github.com/moby/buildkit/frontend/dockerfile/parser"
)

// prepareDockerfile substitutes the base and puts every image the Dockerfile
// names into the engine. Each but the base is pulled even when it is here, so
// that an image which only this machine holds is not read by naming it.
func (b *Builder) prepareDockerfile(ctx context.Context, source []byte) ([]byte, error) {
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

	if plan.usesBase {
		if _, err := b.base(ctx); err != nil {
			return nil, imageFailure("the sandbox image could not be had", err)
		}
	}
	pulled := map[externalImage]bool{}
	for _, image := range plan.images {
		if pulled[image] {
			continue
		}
		pulled[image] = true
		if err := b.pullNamed(ctx, image); err != nil {
			return nil, imageFailure("the image "+image.ref+" the Dockerfile names could not be had", err)
		}
	}
	return plan.content, nil
}

func (b *Builder) pullNamed(ctx context.Context, image externalImage) error {
	if err := b.Engine.PullImage(ctx, image.ref, nil); err != nil {
		return err
	}
	if !image.stageBase {
		return nil
	}
	held, err := b.Engine.InspectImage(ctx, image.ref)
	if err != nil {
		return err
	}
	return checkTriggers(held.OnBuild)
}

// checkTriggers refuses a base whose ONBUILD instructions read from an image or
// a stage, which would reach an image nothing pulled.
func checkTriggers(triggers []string) error {
	for _, instruction := range triggers {
		parsed, err := parser.Parse(strings.NewReader(instruction))
		if err != nil {
			return fmt.Errorf("read its ONBUILD instructions: %w", err)
		}
		for _, node := range parsed.AST.Children {
			from, err := sources(node)
			if err != nil || len(from) > 0 {
				return fmt.Errorf("its ONBUILD instructions read from another image, which is not supported")
			}
		}
	}
	return nil
}
