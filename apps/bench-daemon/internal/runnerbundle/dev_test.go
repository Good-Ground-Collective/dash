//go:build !runnerbundle

package runnerbundle

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestNewWithoutTheTagAndWithoutAnOverrideSaysWhyTasksAreOff(t *testing.T) {
	_, err := New(Options{StateDir: t.TempDir(), Node: recordedNode(t, "/n/node")})

	if !errors.Is(err, ErrTasksOff) {
		t.Fatalf("New() error = %v, want %v", err, ErrTasksOff)
	}
	if !strings.Contains(err.Error(), "BENCH_DAEMON_RUNNER") {
		t.Errorf("New() error %q does not name BENCH_DAEMON_RUNNER", err)
	}
}

func TestNewWithoutTheTagRunsTheOverrideInPlace(t *testing.T) {
	script := filepath.Join(t.TempDir(), "main.mjs")
	if err := os.WriteFile(script, fixtureBundle, 0o600); err != nil {
		t.Fatal(err)
	}

	source, err := New(Options{DevRunner: script, Node: recordedNode(t, "/n/node")})

	if err != nil {
		t.Fatalf("New() failed: %v", err)
	}
	_, got, err := source.Command(context.Background())
	if err != nil {
		t.Fatalf("Command() failed: %v", err)
	}
	if got != script {
		t.Errorf("Command() script = %q, want the override %q", got, script)
	}
}
