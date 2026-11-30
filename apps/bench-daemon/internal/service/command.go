package service

import (
	"context"
	"fmt"
	"os/exec"
	"strings"
)

// Command is one program the installer runs to drive the service manager.
type Command struct {
	Name string
	Args []string
}

// String shows the command the way a person would type it in a shell.
func (c Command) String() string {
	words := make([]string, 0, len(c.Args)+1)
	words = append(words, shellWord(c.Name))
	for _, arg := range c.Args {
		words = append(words, shellWord(arg))
	}
	return strings.Join(words, " ")
}

func shellWord(word string) string {
	unsafe := func(r rune) bool {
		plain := r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r >= '0' && r <= '9' || strings.ContainsRune("_-./:@=", r)
		return !plain
	}
	if word != "" && strings.IndexFunc(word, unsafe) < 0 {
		return word
	}
	return "'" + strings.ReplaceAll(word, "'", `'\''`) + "'"
}

// Runner runs a Command and returns what it printed.
type Runner interface {
	Run(ctx context.Context, command Command) ([]byte, error)
}

// ExecRunner runs commands on this machine.
type ExecRunner struct{}

// Run runs command and returns its combined output.
func (ExecRunner) Run(ctx context.Context, command Command) ([]byte, error) {
	output, err := exec.CommandContext(ctx, command.Name, command.Args...).CombinedOutput()
	if err != nil {
		return output, fmt.Errorf("%s: %w", command, err)
	}
	return output, nil
}
