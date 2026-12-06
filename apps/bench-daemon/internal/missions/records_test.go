package missions_test

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/missions"
)

func TestReadRecordsSkipsWhatItCannotUse(t *testing.T) {
	dir := t.TempDir()
	files := map[string]string{
		"good.json":       `{"sessionId":"s1","harness":"codex","kind":"initiative","id":"4","cwd":"/work/repo","repository":"octo/repo","startedAt":"2026-12-05T10:00:00.000Z"}`,
		".pending.json":   `{"sessionId":"s2","harness":"codex","kind":"epic","id":"4","cwd":"/work/repo"}`,
		"notes.txt":       `{"sessionId":"s3","harness":"codex","kind":"epic","id":"4","cwd":"/work/repo"}`,
		"broken.json":     `{"sessionId":`,
		"relative.json":   `{"sessionId":"s4","harness":"codex","kind":"epic","id":"4","cwd":"repo"}`,
		"other-kind.json": `{"sessionId":"s5","harness":"codex","kind":"milestone","id":"4","cwd":"/work/repo"}`,
		"no-id.json":      `{"sessionId":"s6","harness":"codex","kind":"epic","cwd":"/work/repo"}`,
	}
	for name, content := range files {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(content), 0o600); err != nil {
			t.Fatal(err)
		}
	}

	got := missions.ReadRecords(dir)

	want := []missions.Record{{
		SessionID: "s1", Harness: "codex", Kind: "initiative", ID: "4", Cwd: "/work/repo",
		Repository: "octo/repo", StartedAt: "2026-12-05T10:00:00.000Z",
	}}
	if diff := cmp.Diff(want, got); diff != "" {
		t.Errorf("ReadRecords() (-want +got):\n%s", diff)
	}
}

func TestReadRecordsOfAMissingFolderIsEmpty(t *testing.T) {
	if got := missions.ReadRecords(filepath.Join(t.TempDir(), "absent")); len(got) != 0 {
		t.Errorf("ReadRecords() = %v, want none", got)
	}
}
