package command_test

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/heartbeats"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/mailbox"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/runstate"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const serviceRequestID = "a1000000-0000-4000-8000-000000000001"

// plantServiceFiles leaves a request for a service, its reply and a request
// still being written in the session's services folder, and answers their paths.
func plantServiceFiles(t *testing.T, state runstate.State, session string) []string {
	t.Helper()
	directory := filepath.Join(state.MailboxRoot(), session)
	request, requestErr := standards.ServiceRequestFile(directory, serviceRequestID)
	reply, replyErr := standards.ServiceReplyFile(directory, serviceRequestID)
	services := standards.ServicesDirectory(directory)
	if err := errors.Join(requestErr, replyErr, os.MkdirAll(services, 0o700)); err != nil {
		t.Fatal(err)
	}

	paths := []string{request, reply, filepath.Join(services, "."+serviceRequestID+".request.tmp")}
	for _, path := range paths {
		content := `{"schemaVersion":"1.0","kind":"sandbox.service-request","id":"` + serviceRequestID + `","emittedAt":"2026-12-04T10:00:00Z","payload":{"sessionId":"` + session + `","service":"redis","reason":"cache"}}`
		if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	return paths
}

// wantNothingKept checks that a run's folders went with nothing held back,
// tried again or reported lost.
func (b *runBench) wantNothingKept(t *testing.T) {
	t.Helper()
	said := b.said.String()
	for _, unwanted := range []string{"keeping the state folders", lastTry, "never sent"} {
		if strings.Contains(said, unwanted) {
			t.Errorf("output = %s, want no %q", said, unwanted)
		}
	}
}

func TestServeSendsNothingFromTheServicesFoldersOfARunThatGoesOn(t *testing.T) {
	b := newRunBench(t, writingScript)
	taskID := b.server.QueueTask("asks for a service")
	b.start(t)
	mailboxRoot, hooksRoot := b.roots(t, taskID)
	hooks := heartbeats.Dir{Root: hooksRoot}
	waitFor(t, "what the run has in its outboxes to be delivered", func() bool {
		beats, err := hooks.Waiting()
		envelopes, listErr := (&mailbox.Forwarder{Root: mailboxRoot}).Waiting()
		return err == nil && listErr == nil && len(beats) == 0 && len(envelopes) == 0 &&
			len(b.server.MailboxEnvelopes()) == 3 && len(b.server.Heartbeats()) == 1
	})
	_, held, err := b.template.States.State(taskID)
	if err != nil || !held {
		t.Fatalf("the run is held = %v, %v; want it going on", held, err)
	}
	state := runstate.State{Dir: filepath.Join(b.template.States.Dir, taskID)}
	plantServiceFiles(t, state, "s-"+taskID)
	plantServiceFiles(t, state, "s-services-only")

	b.morePolls(t)
	if envelopes, beats := len(b.server.MailboxEnvelopes()), len(b.server.Heartbeats()); envelopes != 3 || beats != 1 {
		t.Errorf("Dash stored %d envelopes and %d heartbeats, want only the 3 and 1 of the outboxes", envelopes, beats)
	}

	b.finish(t)
	b.stateRemoved(t, taskID)
	b.stop()
	b.wantNothingKept(t)
}

func TestServeRemovesAnEndedRunThatLeftOnlyServiceFiles(t *testing.T) {
	tests := []struct {
		name string
		ago  time.Duration
	}{
		{name: "ended an hour ago", ago: time.Hour},
		{name: "ended over a week ago", ago: 8 * 24 * time.Hour},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			b := newRunBench(t, writingScript)
			plantServiceFiles(t, b.openRun(t, "task-1"), "s-1")
			b.endRun(t, "task-1", test.ago)

			b.start(t)
			b.stateRemoved(t, "task-1")
			waitFor(t, "the folder to be deleted", func() bool { return len(b.setAside(t)) == 0 })
			b.stop()

			b.wantNothingKept(t)
			if envelopes, beats := b.server.MailboxRequests(), b.server.Deliveries(); envelopes != 0 || beats != 0 {
				t.Errorf("Dash was sent %d mailbox batches and %d heartbeat batches, want none", envelopes, beats)
			}
		})
	}
}
