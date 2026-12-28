package heartbeats_test

import (
	"errors"
	"os"
	"path/filepath"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/files"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/heartbeats"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/runscope"
)

func TestADirWithAGateCountsNoLinkedOrRefusedOutboxAsWaiting(t *testing.T) {
	const theirs = `{"payload":{"sessionId":"victim"}}` + "\n"
	cases := []struct {
		name  string
		scope runscope.Scope
		plant func(outbox, elsewhere string) error
	}{
		{"a link within the run's folder", runscope.Scope{}, func(outbox, elsewhere string) error {
			return errors.Join(os.MkdirAll(outbox, 0o700), os.Symlink("../other.jsonl", filepath.Join(outbox, "s.jsonl")))
		}},
		{"a linked outbox", runscope.Scope{}, func(outbox, elsewhere string) error { return os.Symlink("folder", outbox) }},
		{"only refused lines", runscope.Scope{Boxed: true, Sessions: []string{"s"}}, func(outbox, elsewhere string) error {
			return errors.Join(os.MkdirAll(outbox, 0o700), os.WriteFile(filepath.Join(outbox, "s.jsonl"), []byte(theirs+theirs), 0o600))
		}},
		{"no session yet", runscope.Scope{Boxed: true}, func(outbox, elsewhere string) error {
			return errors.Join(os.MkdirAll(outbox, 0o700), os.WriteFile(filepath.Join(outbox, "s.jsonl"), []byte(theirs), 0o600))
		}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			run := t.TempDir()
			root := filepath.Join(run, "dash")
			elsewhere := filepath.Join(root, "other.jsonl")
			if err := errors.Join(
				os.MkdirAll(filepath.Join(root, "folder"), 0o700), os.WriteFile(elsewhere, []byte(theirs), 0o600),
				os.WriteFile(filepath.Join(root, "folder", "s.jsonl"), []byte(theirs), 0o600),
				tc.plant(filepath.Join(root, "outbox"), elsewhere),
			); err != nil {
				t.Fatal(err)
			}
			confined, err := files.OpenConfined(run)
			if err != nil {
				t.Fatal(err)
			}
			defer func() { _ = confined.Close() }()
			gate := &runscope.Gate{Read: func() (runscope.Scope, error) { return tc.scope, nil }}
			dir := heartbeats.Dir{Root: root, Files: confined, Gate: gate}

			waiting, err := dir.Waiting()
			history, historyErr := dir.History()

			if len(waiting) != 0 || err != nil || len(history) != 0 || historyErr != nil {
				t.Errorf("Waiting() = %v, %v, History() = %q, %v; want nothing", waiting, err, history, historyErr)
			}
		})
	}
}
