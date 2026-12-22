package tasks

import (
	"context"
	"slices"
	"sync"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
)

const (
	// maxTranscriptBatch is the most lines one call stores.
	maxTranscriptBatch = 100

	// maxTranscriptBatchBytes is the most text one call carries, well under what
	// Dash accepts as a request.
	maxTranscriptBatchBytes = 256 << 10
)

// transcriptSender stores the agent's finished text and tool lines in Dash from
// a goroutine of its own. Every line is numbered in order and sent again until
// Dash takes it, and Dash ignores a number it already holds, so a line is never
// lost and never stored twice. While the relay runs it retries for as long as
// Dash is out of reach; once the relay finishes it gives up after as many
// attempts as a result gets.
type transcriptSender struct {
	relay *chatRelay
	wake  chan struct{}

	mu      sync.Mutex
	waiting []dash.TranscriptEntry
	nextSeq int
}

// add numbers the line and queues it.
func (s *transcriptSender) add(entry dash.TranscriptEntry) {
	if entry.Text == "" && entry.Role == "agent" {
		return
	}

	s.mu.Lock()
	entry.Seq = s.nextSeq
	s.nextSeq++
	s.waiting = append(s.waiting, entry)
	s.mu.Unlock()

	select {
	case s.wake <- struct{}{}:
	default:
	}
}

// batch is the lines to send next, oldest first, which stay queued until Dash
// takes them.
func (s *transcriptSender) batch() []dash.TranscriptEntry {
	s.mu.Lock()
	defer s.mu.Unlock()

	size := 0
	for i, entry := range s.waiting {
		size += len(entry.Text)
		if i == maxTranscriptBatch || (i > 0 && size > maxTranscriptBatchBytes) {
			return slices.Clone(s.waiting[:i])
		}
	}
	return slices.Clone(s.waiting)
}

// settle drops the first count lines, which Dash took or refused for good.
func (s *transcriptSender) settle(count int) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.waiting = s.waiting[min(count, len(s.waiting)):]
}

func (s *transcriptSender) isClosing() bool {
	select {
	case <-s.relay.closed:
		return true
	default:
		return false
	}
}

// run sends the lines as they come, until the relay has finished and nothing
// waits, or the daemon stops. ctx is the daemon's, not the relay's.
func (s *transcriptSender) run(ctx context.Context) {
	closingFailures := 0
	for {
		batch := s.batch()
		if len(batch) == 0 {
			select {
			case <-s.wake:
				continue
			case <-s.relay.closed:
				if len(s.batch()) == 0 {
					return
				}
				continue
			case <-ctx.Done():
				return
			}
		}
		if s.relay.leaseLost.Load() {
			s.settle(len(batch))
			continue
		}

		err := s.send(ctx, batch)
		if err == nil {
			closingFailures = 0
			continue
		}
		if s.isClosing() {
			closingFailures++
		}
		if closingFailures >= resultAttempts {
			s.relay.say("could not store the chat's last lines: %v", err)
			return
		}
		if !sleep(ctx, s.relay.supervisor.resultRetry()) {
			s.relay.say("stopping, the chat's last lines are not stored: %v", err)
			return
		}
	}
}

// send stores the batch and drops it from the queue once Dash took it. A batch
// Dash refuses as invalid is sent a line at a time, so one line it will never
// take cannot hold the others back, and that line is dropped.
func (s *transcriptSender) send(ctx context.Context, batch []dash.TranscriptEntry) error {
	err := s.store(ctx, batch)
	switch {
	case err == nil:
		s.settle(len(batch))
		return nil
	case s.relay.noteLeaseLost(err):
		s.settle(len(batch))
		return nil
	case !dash.RefusedAsInvalid(err):
		return err
	case len(batch) > 1:
		return s.sendOneByOne(ctx, batch)
	}
	s.relay.say("dropped a chat line Dash refused: %v", err)
	s.settle(1)
	return nil
}

func (s *transcriptSender) sendOneByOne(ctx context.Context, batch []dash.TranscriptEntry) error {
	for _, entry := range batch {
		if err := s.send(ctx, []dash.TranscriptEntry{entry}); err != nil {
			return err
		}
	}
	return nil
}

func (s *transcriptSender) store(ctx context.Context, batch []dash.TranscriptEntry) error {
	return s.relay.call(ctx, true, func(call context.Context) error {
		return s.relay.supervisor.Link.ReportTranscript(call, s.relay.taskID, s.relay.claimID, batch)
	})
}
