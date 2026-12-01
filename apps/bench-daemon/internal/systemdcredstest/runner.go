// Package systemdcredstest is a fake systemd-creds for tests: it "encrypts"
// into a form that does not contain the plaintext and never runs the real
// binary.
package systemdcredstest

import (
	"context"
	"encoding/hex"
	"errors"
	"os"
	"strings"
	"sync"
)

const sealedPrefix = "fake-sealed:"

// Runner encrypts and decrypts the way systemd-creds is called, with
// hex-encoded output standing in for ciphertext.
type Runner struct {
	// Err, when set, makes every call fail with it.
	Err error

	mu       sync.Mutex
	commands [][]string
}

// Run records the arguments and handles the `encrypt` and `decrypt` verbs.
func (r *Runner) Run(ctx context.Context, stdin []byte, args ...string) ([]byte, error) {
	r.mu.Lock()
	r.commands = append(r.commands, append([]string(nil), args...))
	r.mu.Unlock()

	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if r.Err != nil {
		return nil, r.Err
	}
	switch args[0] {
	case "encrypt":
		sealed := sealedPrefix + hex.EncodeToString(stdin)
		return nil, os.WriteFile(args[len(args)-1], []byte(sealed), 0o644)
	case "decrypt":
		sealed, err := os.ReadFile(args[len(args)-2])
		if err != nil {
			return nil, err
		}
		return hex.DecodeString(strings.TrimPrefix(string(sealed), sealedPrefix))
	}
	return nil, errors.New("unknown systemd-creds verb " + args[0])
}

// Commands are the argument lists of every call so far.
func (r *Runner) Commands() [][]string {
	r.mu.Lock()
	defer r.mu.Unlock()
	return append([][]string(nil), r.commands...)
}
