// Package servicetest is a fake service manager for tests: it records the
// commands the installer would run and never touches launchctl, systemctl or
// loginctl.
package servicetest

import (
	"context"
	"strings"
	"sync"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/service"
)

// Runner records commands and fails the ones whose text contains a key of
// Failures. A command whose text contains a key of Outputs prints its value.
type Runner struct {
	// Failures maps text found in a command's String to the error it returns.
	Failures map[string]error

	// Outputs maps text found in a command's String to what it prints when it
	// does not fail.
	Outputs map[string]string

	mu       sync.Mutex
	commands []string
}

// Run records command and returns the failure registered for it, if any.
func (r *Runner) Run(_ context.Context, command service.Command) ([]byte, error) {
	r.mu.Lock()
	defer r.mu.Unlock()

	text := command.String()
	r.commands = append(r.commands, text)
	for fragment, err := range r.Failures {
		if strings.Contains(text, fragment) {
			return []byte("simulated failure"), err
		}
	}
	for fragment, output := range r.Outputs {
		if strings.Contains(text, fragment) {
			return []byte(output), nil
		}
	}
	return nil, nil
}

// Commands are the commands run so far, as a person would type them.
func (r *Runner) Commands() []string {
	r.mu.Lock()
	defer r.mu.Unlock()
	return append([]string(nil), r.commands...)
}
