package sandbox

import (
	"bytes"
	"errors"
	"fmt"
	"regexp"

	"github.com/moby/buildkit/frontend/dockerfile/instructions"
	"github.com/moby/buildkit/frontend/dockerfile/parser"
)

// A build without a network still fetches a remote ADD, which the engine does
// itself. So every ADD source has to be plainly a path of the build context:
// no URL or git address, and no variable, quote or escape that could make one.
var (
	contextPath = regexp.MustCompile(`^[A-Za-z0-9_.,/*?\[\]+=~-]+$`)

	errRemoteAdd = errors.New("ADD can only name plain paths of the repository here, with no URL, variable, quote or escape")
)

const offlineNote = " (an agent has worked in this folder and the task is cut off from this machine, so its changed Dockerfile is built without a network)"

// checkFetchesNothing refuses a Dockerfile, already read by planDockerfile,
// with an ADD that could fetch something, also under an ONBUILD.
func checkFetchesNothing(content []byte) error {
	parsed, err := parser.Parse(bytes.NewReader(content))
	if err != nil {
		return fmt.Errorf("read the Dockerfile: %w", err)
	}
	for _, node := range parsed.AST.Children {
		if err := checkNodeFetchesNothing(node); err != nil {
			return instructionRead{node: node}.failure(err)
		}
	}
	return nil
}

// checkNodeFetchesNothing checks an instruction, and for an ONBUILD both ways
// the engine reads what it holds.
func checkNodeFetchesNothing(node *parser.Node) error {
	command, err := readInstruction(node)
	if err != nil {
		return err
	}
	onBuild, ok := command.(*instructions.OnbuildCommand)
	if !ok {
		return checkAdd(command)
	}

	written := *node.Next.Children[0]
	written.Heredocs = node.Heredocs
	if err := checkNodeFetchesNothing(&written); err != nil {
		return err
	}
	return checkTriggersFetchNothing([]string{onBuild.Expression})
}

// checkTriggersFetchNothing is checkFetchesNothing for ONBUILD instructions.
func checkTriggersFetchNothing(triggers []string) error {
	for _, text := range triggers {
		command, err := readTrigger(text)
		if err != nil {
			return err
		}
		if err := checkAdd(command); err != nil {
			return err
		}
	}
	return nil
}

func checkAdd(command any) error {
	add, ok := command.(*instructions.AddCommand)
	if !ok {
		return nil
	}
	for _, source := range add.SourcePaths {
		if !contextPath.MatchString(source) {
			return errRemoteAdd
		}
	}
	return nil
}
