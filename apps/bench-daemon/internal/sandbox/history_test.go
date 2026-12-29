package sandbox_test

import (
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
)

const damagedHistory = `{"used":{"dash-pnpm-store-old":"kept-to-itself"}}`

// damaged is the path of a history file in dir that cannot be parsed.
func damaged(t *testing.T, dir string) string {
	t.Helper()

	path := filepath.Join(dir, "history.json")
	if err := os.WriteFile(path, []byte(damagedHistory), 0o600); err != nil {
		t.Fatal(err)
	}
	return path
}

func TestPruneReportsAHistoryItCannotReadOrWriteAndStillPrunes(t *testing.T) {
	cases := map[string]struct {
		path  func(t *testing.T, dir string) string
		wants string
		// valueless says the bench's value cannot be had, so nothing of the
		// bench's is removed.
		valueless bool
	}{
		"damaged, with no bench value": {wants: "is damaged", valueless: true, path: damaged},
		"damaged":                      {wants: "is damaged", path: damaged},
		"unreadable":                   {wants: "read the history", path: func(_ *testing.T, dir string) string { return dir }},
		"missing":                      {path: func(_ *testing.T, dir string) string { return filepath.Join(dir, "history.json") }},
		"none is kept":                 {path: func(*testing.T, string) string { return "" }},
	}
	for name, test := range cases {
		t.Run(name, func(t *testing.T) {
			engine := &diskEngine{volumes: []docker.VolumeUsage{store("dash-pnpm-store-old", myBench, 10, 0, 1)}}
			builder := pruner(t, engine, sandbox.DiskLimits{ImageBytes: 2, StoreBytes: 1}, "")
			builder.HistoryPath = test.path(t, t.TempDir())
			left := []string{"dash-pnpm-store-old"}
			if test.valueless {
				builder.Bench, left = func() string { return "" }, nil
			}

			err := builder.Prune(t.Context(), keeping())

			switch {
			case test.wants == "" && err != nil:
				t.Errorf("Prune() = %v, want no error", err)
			case test.wants != "" && (err == nil || strings.Count(err.Error(), test.wants) != 1):
				t.Errorf("Prune() = %v, want %q said once", err, test.wants)
			case err != nil && strings.Contains(err.Error(), "kept-to-itself"):
				t.Errorf("Prune() = %v, which quotes the file", err)
			}
			if !slices.Equal(engine.removed, left) {
				t.Errorf("removed %v, want %v", engine.removed, left)
			}
		})
	}
}

func TestWhatABuildFindsWrongWithTheHistoryIsReportedByTheNextPruneAlone(t *testing.T) {
	cases := map[string]struct{ file, content, wants string }{
		"damaged and written over": {file: "history.json", content: damagedHistory, wants: "is damaged"},
		"cannot be written":        {file: strings.Repeat("h", 250), wants: "keep the history"},
	}
	for name, test := range cases {
		t.Run(name, func(t *testing.T) {
			h := benchHarness()
			h.builder.HistoryPath = filepath.Join(t.TempDir(), test.file)
			if test.content != "" {
				if err := os.WriteFile(h.builder.HistoryPath, []byte(test.content), 0o600); err != nil {
					t.Fatal(err)
				}
			}
			h.builder.Engine = diskOver{Engine: h.engine, disk: &diskEngine{}}
			h.builder.DiskLimits = func() (sandbox.DiskLimits, error) { return sandbox.DiskLimits{ImageBytes: 2, StoreBytes: 1}, nil }

			if _, err := h.builder.Build(t.Context(), sandbox.Request{TaskID: taskID, ClaimID: "claim-1", Dir: repository(t, nil), Boxed: true, LocalNetwork: true}); err != nil {
				t.Fatalf("Build() = %v, want the history to fail no build", err)
			}

			if err := h.builder.Prune(t.Context(), keeping()); err == nil || !strings.Contains(err.Error(), test.wants) {
				t.Errorf("Prune() = %v, want %q", err, test.wants)
			}
			if test.content != "" {
				if err := h.builder.Prune(t.Context(), keeping()); err != nil {
					t.Errorf("the next Prune() = %v, want the damage said once", err)
				}
			}
		})
	}
}
