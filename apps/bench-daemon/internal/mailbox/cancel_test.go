package mailbox_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"path/filepath"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/files"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/mailbox"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/runscope"
)

const refusedFiles = 200

// cancellingFiles cancels at the first file read, and counts the reads.
type cancellingFiles struct {
	files.Host
	cancel context.CancelFunc
	reads  int
}

func (f *cancellingFiles) ReadFile(name string) ([]byte, error) {
	f.reads++
	f.cancel()
	return f.Host.ReadFile(name)
}

// manyRefused is a boxed run's forwarder with many files it may not send, which
// is cancelled once it reads one.
func manyRefused(t *testing.T) (*mailbox.Forwarder, *cancellingFiles, context.Context) {
	t.Helper()
	root := t.TempDir()
	for i := range refusedFiles {
		writeFile(t, filepath.Join(root, "own", "outbox", fmt.Sprintf("%03d.json", i)), `{"payload":{"sessionId":"victim"}}`)
	}
	ctx, cancel := context.WithCancel(t.Context())
	t.Cleanup(cancel)
	read := &cancellingFiles{cancel: cancel}
	return &mailbox.Forwarder{
		Root: root, Files: read, Claim: alwaysClaimed{}, PollInterval: time.Millisecond,
		Gate: &runscope.Gate{Read: func() (runscope.Scope, error) {
			return runscope.Scope{Boxed: true, Sessions: []string{"own"}}, nil
		}},
		Send: func(_ context.Context, batch []json.RawMessage) ([]dash.MailboxResult, error) {
			t.Errorf("sent %q, want nothing", batch)
			return make([]dash.MailboxResult, len(batch)), nil
		},
	}, read, ctx
}

func wantAllLeft(t *testing.T, root string) {
	t.Helper()
	left, err := filepath.Glob(filepath.Join(root, "own", "outbox", "*.json"))
	if err != nil || len(left) != refusedFiles {
		t.Errorf("%d files are left, %v; want all %d", len(left), err, refusedFiles)
	}
}

func TestForwarderStopsReadingOnceCancelled(t *testing.T) {
	forwarder, read, ctx := manyRefused(t)

	if err := forwarder.Run(ctx); err != nil {
		t.Fatal(err)
	}

	if read.reads != 1 {
		t.Errorf("read %d files, want none after the one it was cancelled during", read.reads)
	}
	wantAllLeft(t, forwarder.Root)
}

func TestForwarderDoesNotSayNothingWaitsOnceCancelled(t *testing.T) {
	forwarder, read, ctx := manyRefused(t)

	waiting, err := forwarder.Waiting(ctx)

	if !errors.Is(err, context.Canceled) {
		t.Errorf("Waiting() = %d files, %v; want context.Canceled", len(waiting), err)
	}
	if read.reads != 1 {
		t.Errorf("read %d files, want none after the one it was cancelled during", read.reads)
	}
	wantAllLeft(t, forwarder.Root)
}
