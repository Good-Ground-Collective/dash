package mailbox_test

import (
	"context"
	"encoding/json"
	"fmt"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/files"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/mailbox"
)

func TestForwarderBoundsTheBytesOfARunsBatchAndSendsEverything(t *testing.T) {
	tests := []struct {
		name     string
		confined bool
		want     []int
	}{
		{name: "a task run", confined: true, want: []int{2, 2, 1}},
		{name: "the bench-wide root", want: []int{5}},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			root := t.TempDir()
			for i := range 5 {
				writeFile(t, filepath.Join(root, "s1", "outbox", fmt.Sprintf("%d.json", i)),
					`{"kind":"mission.decision","body":"`+strings.Repeat("a", 1_500_000)+`"}`)
			}
			batches := make(chan int, 10)
			forwarder := &mailbox.Forwarder{
				Root: root, Claim: alwaysClaimed{}, PollInterval: time.Millisecond,
				Send: func(_ context.Context, batch []json.RawMessage) ([]dash.MailboxResult, error) {
					batches <- len(batch)
					return make([]dash.MailboxResult, len(batch)), nil
				},
			}
			if test.confined {
				confined, err := files.OpenConfined(root)
				if err != nil {
					t.Fatal(err)
				}
				t.Cleanup(func() { _ = confined.Close() })
				forwarder.Files = confined
			}
			ctx, cancel := context.WithCancel(t.Context())
			done := make(chan error)
			go func() { done <- forwarder.Run(ctx) }()

			var got []int
			for sent := 0; sent < 5; {
				size := <-batches
				got, sent = append(got, size), sent+size
			}
			cancel()
			if err := <-done; err != nil {
				t.Fatal(err)
			}

			if diff := cmp.Diff(test.want, got); diff != "" {
				t.Errorf("batch sizes (-want +got):\n%s", diff)
			}
		})
	}
}
