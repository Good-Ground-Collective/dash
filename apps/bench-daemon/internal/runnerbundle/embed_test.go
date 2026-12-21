//go:build runnerbundle

package runnerbundle

import (
	"context"
	"os"
	"testing"

	"github.com/google/go-cmp/cmp"
)

func TestNewUnpacksTheRunnerEmbeddedInTheBinary(t *testing.T) {
	want, err := os.ReadFile("runner.mjs")
	if err != nil {
		t.Fatal(err)
	}
	source, err := New(Options{StateDir: t.TempDir(), DevRunner: "/ignored.mjs", Node: fixedNode{path: "/n/node"}})
	if err != nil {
		t.Fatalf("New() failed: %v", err)
	}

	_, script, err := source.Command(context.Background())

	if err != nil {
		t.Fatalf("Command() failed: %v", err)
	}
	if diff := cmp.Diff(want, readFile(t, script)); diff != "" {
		t.Errorf("unpacked runner (-want +got):\n%s", diff)
	}
}
