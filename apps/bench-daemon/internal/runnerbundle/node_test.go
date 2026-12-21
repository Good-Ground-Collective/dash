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
