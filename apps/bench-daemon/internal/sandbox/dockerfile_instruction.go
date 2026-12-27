package sandbox

import (
	"errors"
	"fmt"
	"regexp"
	"strings"

	"github.com/moby/buildkit/frontend/dockerfile/instructions"
	"github.com/moby/buildkit/frontend/dockerfile/linter"
	"github.com/moby/buildkit/frontend/dockerfile/parser"
)

var (
	// plainFlag leaves out quotes, escapes, spaces and letters beyond ASCII,
	// which versions of the engine split into flags differently.
	plainFlag    = regexp.MustCompile("^--[!#-&(-\\[\\]-_a-~]+$")
	plainBraces  = regexp.MustCompile(`\$\{[A-Za-z_]\w*(?:\}|:?[-+])`)
	mountKey     = regexp.MustCompile(`^[A-Za-z-]+$`)
	plainHeredoc = regexp.MustCompile(`^\d*<<-?(?:[\w.][\w.-]*|"[\w.][\w.-]*"|'[\w.][\w.-]*')$`)
)

// readInstruction reads one instruction as the engine does, and refuses the
// forms that not every version of the engine reads alike. It passes a linter
// with no rules because the parser panics without one on a check comment.
func readInstruction(node *parser.Node) (any, error) {
	if err := checkFlags(node); err != nil {
		return nil, err
	}
	if err := checkHeredocs(node); err != nil {
		return nil, err
	}
	return instructions.ParseInstructionWithLinter(node, linter.New(&linter.Config{}))
}

func checkFlags(node *parser.Node) error {
	for _, flag := range node.Flags {
		if !plainFlag.MatchString(flag) {
			return fmt.Errorf("the flag %q must be written without quotes, escapes and spaces in its value", flag)
		}
		mount, ok := strings.CutPrefix(flag, "--mount=")
		if !ok {
			continue
		}
		if err := checkMount(mount); err != nil {
			return err
		}
	}
	if node.Next != nil && strings.HasPrefix(node.Next.Value, "--") {
		return fmt.Errorf("%s has %q after its flags have ended: remove the -- before it", node.Value, node.Next.Value)
	}
	return nil
}

func checkMount(mount string) error {
	from := 0
	for field := range strings.SplitSeq(mount, ",") {
		key, _, _ := strings.Cut(field, "=")
		if !mountKey.MatchString(key) {
			return fmt.Errorf("the mount %q cannot be worked out: write its options as plain key=value pairs", mount)
		}
		if strings.EqualFold(key, "from") {
			from++
		}
	}
	if from > 1 {
		return fmt.Errorf("the mount %q has more than one from", mount)
	}
	return nil
}

// checkHeredocs refuses what only some versions of the engine take for a
// heredoc, since its lines are instructions to the others. A version that does
// not know a form of ${...} finds no heredoc on that line.
func checkHeredocs(node *parser.Node) error {
	plain := 0
	for word := range strings.FieldsSeq(node.Original) {
		if plainHeredoc.MatchString(word) {
			plain++
		}
	}
	if plain != len(node.Heredocs) {
		return errors.New("a heredoc must be written as <<NAME, with no space and outside of quotes")
	}
	if plain == 0 {
		return nil
	}

	command := node
	if command.Next != nil && len(command.Next.Children) > 0 {
		command = command.Next.Children[0]
	}
	if command.Next != nil && strings.HasPrefix(command.Next.Value, "[") {
		return errors.New("an instruction with a heredoc must not start with [")
	}
	if strings.Count(node.Original, "${") != len(plainBraces.FindAllString(node.Original, -1)) {
		return errors.New("a line with a heredoc can use ${...} only as ${NAME}, ${NAME:-word}, ${NAME-word}, ${NAME:+word} or ${NAME+word}")
	}
	return nil
}

// readTrigger reads the text of an ONBUILD as the engine does when a build runs
// it: by itself, as exactly one instruction. A trigger that holds another would
// run it in a later stage, so that is refused. So is a comment, which can make
// the engine's own parser panic.
func readTrigger(text string) (any, error) {
	parsed, err := parser.Parse(strings.NewReader(text))
	if err != nil {
		return nil, fmt.Errorf("read the ONBUILD: %w", err)
	}
	node := parsed.AST.Children[0]
	if len(parsed.AST.Children) != 1 || len(node.PrevComment) > 0 || parsed.EscapeToken != parser.DefaultEscapeToken {
		return nil, errors.New("an ONBUILD must hold one instruction and no comment or directive")
	}
	command, err := readInstruction(node)
	if err != nil {
		return nil, err
	}
	switch command.(type) {
	case *instructions.OnbuildCommand, *instructions.Stage:
		return nil, errors.New("an ONBUILD must not hold ONBUILD or FROM")
	}
	return command, nil
}

// sources answers what a COPY or a RUN names as the places it takes files from:
// images, stages and scratch.
func sources(command any) []string {
	var from []string
	switch command := command.(type) {
	case *instructions.CopyCommand:
		from = append(from, command.From)
	case *instructions.RunCommand:
		for _, mount := range instructions.GetMounts(command) {
			from = append(from, mount.From)
		}
	}
	var named []string
	for _, name := range from {
		if name != "" {
			named = append(named, name)
		}
	}
	return named
}
