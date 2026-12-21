//go:build unix

package tasks_test

import (
	"os"
	"strings"
	"testing"
)

func TestSupervisorSaysWhichTaskLeftAFolderItCouldNotRemove(t *testing.T) {
	if os.Geteuid() == 0 {
		t.Skip("root removes folders whatever their parent's permissions")
	}
	b := newBench(t, "wait-for-cancel")
	root := b.workspaces.Root
	taskID := b.server.QueueTask("never mind")
	b.start()

	b.file("start-" + taskID + ".json")
	if err := os.Chmod(root, 0o555); err != nil {
		t.Fatalf("make the workspace root read-only: %v", err)
	}
	t.Cleanup(func() {
		if err := os.Chmod(root, 0o755); err != nil {
			t.Errorf("make the workspace root writable again: %v", err)
		}
	})
	b.server.RequestTaskCancel(taskID)
	b.waitForResult()

	want := "task " + taskID + ": remove the folder for task " + taskID + ":"
	waitFor(t, "the release failure to be said", func() bool { return strings.Contains(b.output.String(), want) })
	entries, err := os.ReadDir(root)
	if err != nil {
		t.Fatalf("read the workspace root: %v", err)
	}
	if len(entries) != 1 {
		t.Errorf("the workspace root holds %d entries, want the 1 folder that could not be removed", len(entries))
	}
}
