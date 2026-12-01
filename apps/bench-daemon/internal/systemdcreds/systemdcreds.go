// Package systemdcreds keeps the bench's API key as a systemd credential:
// encrypted by `systemd-creds` to this user and host, so the key never sits in
// a file in readable form. It is how a headless Linux machine with no Secret
// Service can still be a bench.
package systemdcreds

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/keychain"
)

const (
	credentialName      = "bench-api-key"
	probeCredentialName = "availability-probe"
	probeValue          = "probe"
	commandTimeout      = 30 * time.Second
	binary              = "systemd-creds"
)

// Runner runs `systemd-creds` with the given arguments, feeding stdin to it,
// and returns what it wrote to stdout. The key only ever travels through stdin
// and stdout, never through arguments.
type Runner interface {
	Run(ctx context.Context, stdin []byte, args ...string) ([]byte, error)
}

// ExecRunner runs the real systemd-creds binary.
type ExecRunner struct{}

// Run runs systemd-creds, failing with its error output when it exits non-zero.
func (ExecRunner) Run(ctx context.Context, stdin []byte, args ...string) ([]byte, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}

	ctx, cancel := context.WithTimeout(ctx, commandTimeout)
	defer cancel()

	var stdout, stderr bytes.Buffer
	command := exec.CommandContext(ctx, binary, args...)
	command.Stdin = bytes.NewReader(stdin)
	command.Stdout = &stdout
	command.Stderr = &stderr
	if err := command.Run(); err != nil {
		return nil, fmt.Errorf("%s %s: %w: %s", binary, args[0], err, strings.TrimSpace(stderr.String()))
	}
	return stdout.Bytes(), nil
}

// UnavailableError means systemd-creds cannot keep the key on this machine: it
// is not installed, is older than systemd 256, or has no host key to encrypt
// with.
type UnavailableError struct {
	Cause error
}

// Error says what systemd-creds needs. Per-user credentials arrived in systemd
// 256; 250 only covers system credentials, which need root.
func (e *UnavailableError) Error() string {
	return fmt.Sprintf("systemd-creds cannot encrypt the bench key for this user (it needs systemd 256 or newer, for per-user credentials): %v", e.Cause)
}

// Unwrap returns the error systemd-creds reported.
func (e *UnavailableError) Unwrap() error { return e.Cause }

// Store keeps the key as one encrypted credential file at Path. Credentials
// are encrypted per user, because only per-user credentials work without root.
type Store struct {
	Runner Runner

	// Path is the credential file, created with mode 0600.
	Path string
}

// Exists says whether a credential file is present, without decrypting it.
func (s Store) Exists() bool {
	_, err := os.Stat(s.Path)
	return err == nil
}

// Location describes where the key is, for status and pairing messages.
func (s Store) Location() string {
	return "encrypted with systemd-creds at " + s.Path
}

// SaveProbe encrypts a throwaway value to a test file beside the credential.
// It returns an *UnavailableError when systemd-creds refuses.
func (s Store) SaveProbe(ctx context.Context) error {
	if err := s.encryptTo(ctx, s.probePath(), probeCredentialName, probeValue); err != nil {
		return &UnavailableError{Cause: err}
	}
	return nil
}

// DeleteProbe removes the test file SaveProbe wrote.
func (s Store) DeleteProbe(_ context.Context) error {
	err := os.Remove(s.probePath())
	if err == nil || errors.Is(err, os.ErrNotExist) {
		return nil
	}
	return fmt.Errorf("delete the systemd-creds test file: %w", err)
}

// Key decrypts the stored key, or returns keychain.ErrNoKey when the bench is
// not paired.
func (s Store) Key(ctx context.Context) (string, error) {
	if !s.Exists() {
		return "", keychain.ErrNoKey
	}
	plain, err := s.Runner.Run(ctx, nil, "decrypt", "--user", "--name="+credentialName, s.Path, "-")
	if err != nil {
		return "", fmt.Errorf("decrypt the bench key: %w", err)
	}
	return string(plain), nil
}

// SaveKey encrypts the key into the credential file, replacing any key there.
func (s Store) SaveKey(ctx context.Context, key string) error {
	if err := s.encryptTo(ctx, s.Path, credentialName, key); err != nil {
		return fmt.Errorf("save the bench key with systemd-creds: %w", err)
	}
	return nil
}

// DeleteKey removes the credential file, or returns keychain.ErrNoKey when
// there was none.
func (s Store) DeleteKey(_ context.Context) error {
	err := os.Remove(s.Path)
	if errors.Is(err, os.ErrNotExist) {
		return keychain.ErrNoKey
	}
	if err != nil {
		return fmt.Errorf("delete the systemd-creds bench key: %w", err)
	}
	return nil
}

func (s Store) probePath() string { return s.Path + ".probe" }

// encryptTo writes the encrypted value beside path first and renames it into
// place, so a failed encryption never replaces a working credential.
func (s Store) encryptTo(ctx context.Context, path, name, value string) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return err
	}

	pending := path + ".pending"
	if _, err := s.Runner.Run(ctx, []byte(value), "encrypt", "--user", "--name="+name, "-", pending); err != nil {
		_ = os.Remove(pending)
		return err
	}
	if err := os.Chmod(pending, 0o600); err != nil {
		_ = os.Remove(pending)
		return err
	}
	return os.Rename(pending, path)
}
