package tasks

import (
	"context"
	"strings"
	"sync"
	"unicode/utf8"
)

// maxDeltaBytes is the most text one delta carries, and the most that waits
// for the next: Dash takes 65,536 characters, and a byte is never less than a
// character.
const maxDeltaBytes = 32 << 10

// deltaSender sends the text the agent is writing to Dash from a goroutine of
// its own, so a slow Dash never holds up the runner's output. Text that comes
// while a send is in flight is joined and sent next. The text waiting is
// bounded, and when it overflows the oldest is dropped: a delta only makes the
// conversation feel live, and the transcript holds the finished text.
type deltaSender struct {
	relay *chatRelay
	wake  chan struct{}

	mu      sync.Mutex
	waiting strings.Builder
}

// add queues text for the next send.
func (d *deltaSender) add(text string) {
	if text == "" {
		return
	}
	if len(text) > maxDeltaBytes {
		text = newestText(text)
	}

	d.mu.Lock()
	if d.waiting.Len()+len(text) > maxDeltaBytes {
		d.waiting.Reset()
	}
	d.waiting.WriteString(text)
	d.mu.Unlock()

	select {
	case d.wake <- struct{}{}:
	default:
	}
}

// discard drops the text waiting, because the finished text it was part of has
// come.
func (d *deltaSender) discard() {
	d.mu.Lock()
	defer d.mu.Unlock()
	d.waiting.Reset()
}

func (d *deltaSender) take() string {
	d.mu.Lock()
	defer d.mu.Unlock()
	text := d.waiting.String()
	d.waiting.Reset()
	return text
}

// run sends what waits each time text comes, until ctx ends. A send that fails
// drops its text.
func (d *deltaSender) run(ctx context.Context) {
	for {
		select {
		case <-d.wake:
		case <-ctx.Done():
			return
		}

		text := d.take()
		if text == "" || d.relay.leaseLost.Load() {
			continue
		}

		err := d.relay.call(ctx, false, func(call context.Context) error {
			return d.relay.supervisor.Link.ReportDeltas(call, d.relay.taskID, d.relay.claimID, text)
		})

		if err != nil && !d.relay.noteLeaseLost(err) && ctx.Err() == nil {
			d.relay.say("dropped text Dash did not take: %v", err)
		}
	}
}

// newestText is the end of text that fits maxDeltaBytes, starting on a
// character.
func newestText(text string) string {
	text = text[len(text)-maxDeltaBytes:]
	for text != "" && !utf8.RuneStart(text[0]) {
		text = text[1:]
	}
	return text
}
