package runnerbundle

import (
	"context"
	"errors"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/toolchain"
)

func TestRecordedNodeAnswersTheRecordedPath(t *testing.T) {
	store := toolchain.NewStore(t.TempDir())
	if err := store.Save(toolchain.Record{Tasks: true, Node: toolchain.Tool{Path: "/n/node", Version: "24.0.0"}}); err != nil {
		t.Fatal(err)
	}

	got, err := RecordedNode{Store: store}.NodePath(context.Background())

	if err != nil {
		t.Fatalf("NodePath() failed: %v", err)
	}
	if got != "/n/node" {
		t.Errorf("NodePath() = %q, want %q", got, "/n/node")
	}
}

func TestRecordedNodeFailsWithoutAUsableRecord(t *testing.T) {
	empty := toolchain.NewStore(t.TempDir())
	noTasks := toolchain.NewStore(t.TempDir())
	if err := noTasks.Save(toolchain.Record{}); err != nil {
		t.Fatal(err)
	}
	tests := []struct {
		name  string
		store toolchain.Store
		want  error
	}{
		{"no record", empty, toolchain.ErrNotRecorded},
		{"bench without tasks", noTasks, ErrNoNode},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			_, err := RecordedNode{Store: tt.store}.NodePath(context.Background())

			if !errors.Is(err, tt.want) {
				t.Errorf("NodePath() error = %v, want %v", err, tt.want)
			}
		})
	}
}

func TestRecordedNodeFallsBackToTheLocatedNodeWithoutARecordedOne(t *testing.T) {
	empty := toolchain.NewStore(t.TempDir())
	noNode := toolchain.NewStore(t.TempDir())
	if err := noNode.Save(toolchain.Record{Tasks: true}); err != nil {
		t.Fatal(err)
	}
	noTasks := toolchain.NewStore(t.TempDir())
	if err := noTasks.Save(toolchain.Record{}); err != nil {
		t.Fatal(err)
	}
	locate := func(program string) (string, error) { return "/path/" + program, nil }
	tests := []struct {
		name  string
		store toolchain.Store
		want  string
		err   error
	}{
		{"no record", empty, "/path/node", nil},
		{"record without node", noNode, "/path/node", nil},
		{"bench without tasks", noTasks, "", ErrNoNode},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, err := RecordedNode{Store: tt.store, Locate: locate}.NodePath(context.Background())

			if !errors.Is(err, tt.err) {
				t.Fatalf("NodePath() error = %v, want %v", err, tt.err)
			}
			if got != tt.want {
				t.Errorf("NodePath() = %q, want %q", got, tt.want)
			}
		})
	}
}

func TestRecordedNodeReportsWhenLocateFindsNoNode(t *testing.T) {
	missing := errors.New("not on the path")
	locate := func(string) (string, error) { return "", missing }

	_, err := RecordedNode{Store: toolchain.NewStore(t.TempDir()), Locate: locate}.NodePath(context.Background())

	if !errors.Is(err, missing) {
		t.Errorf("NodePath() error = %v, want %v", err, missing)
	}
}
