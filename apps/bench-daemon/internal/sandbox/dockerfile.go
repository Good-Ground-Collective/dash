package sandbox

import (
	"bytes"
	"errors"
	"fmt"
	"slices"
	"strconv"
	"strings"

	"github.com/moby/buildkit/frontend/dockerfile/instructions"
	"github.com/moby/buildkit/frontend/dockerfile/parser"
)

const (
	dockerfileMaxBytes = 1 << 20

	scratch = "scratch"
)

// dockerfilePlan is what building a Dockerfile takes: its content with the Dash
// base substituted, the images the engine must pull first, since a build cannot
// pull, and whether the base is used.
type dockerfilePlan struct {
	content  []byte
	images   []string
	usesBase bool
}

// planDockerfile reads a Dockerfile, with base as the image that takes the place
// of the Dash base repository wherever it is named, for an engine of the given
// platform. What an engine could read as another image than this does is an
// error, and so is a stage of another platform.
//
// The content is read again once the base is in it, as the engine will read it.
// It is refused unless every image it names is the base or one to pull.
func planDockerfile(source []byte, base, platform string) (dockerfilePlan, error) {
	source, err := withoutSyntax(source)
	if err != nil {
		return dockerfilePlan{}, err
	}
	original, err := readDockerfile(source, platform)
	if err != nil {
		return dockerfilePlan{}, err
	}

	var plan dockerfilePlan
	for _, read := range original.instructions {
		for _, name := range read.images {
			switch {
			case namesCache(name):
				return dockerfilePlan{}, read.failure(errReservedName)
			case namesBase(name):
				plan.usesBase = true
			case !slices.Contains(plan.images, withTag(name)):
				plan.images = append(plan.images, withTag(name))
			}
		}
	}
	plan.content = original.withBase(base)

	sent, err := readDockerfile(plan.content, platform)
	if err != nil {
		return dockerfilePlan{}, fmt.Errorf("with the Dash base image put in: %w", err)
	}
	for _, read := range sent.instructions {
		for _, name := range read.images {
			if (!plan.usesBase || name != base) && !slices.Contains(plan.images, withTag(name)) {
				return dockerfilePlan{}, read.failure(fmt.Errorf("%s could not be replaced by the daemon's own image: name the Dash base image in a FROM, and refer to that stage", name))
			}
		}
	}
	return plan, nil
}

// dockerfileReading is what one reading of a Dockerfile found.
type dockerfileReading struct {
	lines        [][]byte
	instructions []instructionRead
}

// instructionRead is one instruction and the images it names, which are no
// stages and not scratch.
type instructionRead struct {
	node   *parser.Node
	images []string
}

func (i instructionRead) failure(err error) error {
	return fmt.Errorf("line %d of the Dockerfile: %w", i.node.StartLine, err)
}

// dockerfileReader walks one Dockerfile with the engine's own parser.
type dockerfileReader struct {
	// platform is the engine's own, as os/arch.
	platform string
	args     buildArgs
	// stages are the names of the stages read so far, in lower case.
	stages map[string]bool
}

func readDockerfile(source []byte, platform string) (dockerfileReading, error) {
	if err := checkDirectives(source); err != nil {
		return dockerfileReading{}, err
	}
	parsed, err := parser.Parse(bytes.NewReader(source))
	if err != nil {
		return dockerfileReading{}, fmt.Errorf("read the Dockerfile: %w", err)
	}

	reading := dockerfileReading{lines: bytes.SplitAfter(source, []byte("\n"))}
	commands := make([]any, 0, len(parsed.AST.Children))
	for _, node := range parsed.AST.Children {
		read := instructionRead{node: node}
		command, err := readInstruction(node)
		if err != nil {
			return dockerfileReading{}, read.failure(err)
		}
		if _, ok := command.(*instructions.OnbuildCommand); ok && parsed.EscapeToken != parser.DefaultEscapeToken {
			return dockerfileReading{}, read.failure(errors.New(`ONBUILD is read again with \ as the escape character, so remove the escape directive or the ONBUILD`))
		}
		reading.instructions = append(reading.instructions, read)
		commands = append(commands, command)
	}

	r := &dockerfileReader{platform: platform, args: buildArgs{}, stages: map[string]bool{}}
	if err := r.readStages(reading.instructions, commands); err != nil {
		return dockerfileReading{}, err
	}
	for i, command := range commands {
		read := &reading.instructions[i]
		if _, ok := command.(*instructions.Stage); ok {
			continue
		}
		if read.images, err = r.sourceImages(read.node, command); err != nil {
			return dockerfileReading{}, read.failure(err)
		}
	}
	return reading, nil
}

// readStages reads the ARGs before the first FROM and then every FROM, each of
// which can start from a stage before it.
func (r *dockerfileReader) readStages(read []instructionRead, commands []any) error {
	started := false
	for i, command := range commands {
		var err error
		switch command := command.(type) {
		case *instructions.Stage:
			started = true
			read[i].images, err = r.readFrom(command)
		case *instructions.ArgCommand:
			if !started {
				err = r.args.declare(command.Args)
			}
		default:
			if !started {
				err = errors.New("the Dockerfile must start with ARG or FROM")
			}
		}
		if err != nil {
			return read[i].failure(err)
		}
	}
	return nil
}

// readFrom answers the image a stage starts from, unless that is a stage or
// scratch. The engine looks a stage up here by its lower-case name alone.
func (r *dockerfileReader) readFrom(stage *instructions.Stage) ([]string, error) {
	image, known := r.args.expand(stage.BaseName)
	if !known || image == "" {
		return nil, fmt.Errorf("the image of FROM %s cannot be worked out: %s", stage.BaseName, howToNameAnArg)
	}
	if err := r.checkPlatform(stage.Platform); err != nil {
		return nil, err
	}

	var images []string
	switch lower := strings.ToLower(image); {
	case r.stages[image] || image == scratch:
	case r.stages[lower]:
		return nil, fmt.Errorf("FROM %s differs from the stage %s in case: write it as %s", image, lower, lower)
	default:
		if err := checkImageName(image); err != nil {
			return nil, err
		}
		images = []string{image}
	}
	if stage.Name != "" {
		r.stages[stage.Name] = true
	}
	return images, nil
}

// checkPlatform refuses a FROM that asks for a platform other than the
// engine's own, since what it names is pulled for that one only.
func (r *dockerfileReader) checkPlatform(given string) error {
	if given == "" || r.args.isOwnPlatform(given) {
		return nil
	}
	asked, known := r.args.expand(given)
	if !known {
		return fmt.Errorf("the platform %s cannot be worked out: use $BUILDPLATFORM or $TARGETPLATFORM by itself, or %s", given, howToNameAnArg)
	}
	if !samePlatform(asked, r.platform) {
		return fmt.Errorf("FROM asks for the platform %q, and only the engine's own, %s, can be built", asked, r.platform)
	}
	return nil
}

// sourceImages answers the images a COPY or a RUN takes files from, itself or
// under an ONBUILD. The engine reads an ONBUILD a second time when it runs it,
// so both readings must name the same.
func (r *dockerfileReader) sourceImages(node *parser.Node, command any) ([]string, error) {
	onBuild, ok := command.(*instructions.OnbuildCommand)
	if !ok {
		return r.withoutStages(command)
	}

	written := *node.Next.Children[0]
	written.Heredocs = node.Heredocs
	trigger, err := readInstruction(&written)
	if err != nil {
		return nil, err
	}
	now, err := r.withoutStages(trigger)
	if err != nil {
		return nil, err
	}
	trigger, err = readTrigger(onBuild.Expression)
	if err != nil {
		return nil, err
	}
	later, err := r.withoutStages(trigger)
	if err != nil {
		return nil, err
	}
	if !slices.Equal(now, later) {
		return nil, errors.New("the ONBUILD could be read in two ways: write it on one line, without escapes")
	}
	return later, nil
}

// withoutStages answers the images among the sources of a COPY or a RUN. A
// number is the index of a stage to a COPY, and the name of an image to a RUN's
// mount.
func (r *dockerfileReader) withoutStages(command any) ([]string, error) {
	_, copies := command.(*instructions.CopyCommand)
	var images []string
	for _, name := range sources(command) {
		if err := checkImageName(name); err != nil {
			return nil, err
		}
		_, notNumber := strconv.Atoi(name)
		stageIndex := copies && notNumber == nil
		if name != scratch && !stageIndex && !r.stages[strings.ToLower(name)] {
			images = append(images, name)
		}
	}
	return images, nil
}
