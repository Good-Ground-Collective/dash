package tasks

import (
	"context"
	"errors"
	"slices"
	"sync"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
)

const (
	defaultMessagePoll = 2 * time.Second
	maxMessageImages   = 4
)

// messagePump moves the owner's messages from Dash to a runner. It reads them
// while the runner lives, writes each to the runner once, and acknowledges it to
// Dash only after the runner has said it queued it for the agent. A message the
// runner never confirms is not acknowledged, so Dash tells it again to the
// runner of the next claim, which a chat that went idle gets when Dash queues it
// again.
type messagePump struct {
	relay  *chatRelay
	runner *child

	mu sync.Mutex

	// known is every message already written to this runner, so Dash telling it
	// again, because it has not heard the acknowledgement yet, never writes it
	// twice.
	known map[string]struct{}

	// confirmed is the messages the runner queued that Dash has not yet been
	// told.
	confirmed []string

	// stalled is the message line the runner's full queue refused, kept to be
	// sent again without downloading its images again.
	stalled *messageLine

	// interrupt says the owner asked for an interrupt that is not yet written.
	interrupt bool

	wake chan struct{}
}

// confirm notes the runner queued the message, for the pump to acknowledge.
func (p *messagePump) confirm(id string) {
	p.mu.Lock()
	_, written := p.known[id]
	if written && !slices.Contains(p.confirmed, id) {
		p.confirmed = append(p.confirmed, id)
	}
	p.mu.Unlock()

	if written {
		select {
		case p.wake <- struct{}{}:
		default:
		}
	}
}

// run reads the messages at once and then every poll, and acknowledges what the
// runner confirms as it does, until ctx ends.
func (p *messagePump) run(ctx context.Context) {
	ticker := time.NewTicker(p.relay.supervisor.messagePoll())
	defer ticker.Stop()

	p.poll(ctx)
	for {
		select {
		case <-ticker.C:
			p.poll(ctx)
		case <-p.wake:
			p.acknowledge(ctx, false)
		case <-ctx.Done():
			return
		}
	}
}

// poll acknowledges what is confirmed, then reads Dash's messages and writes
// the new ones to the runner, in order. It stops at the first message it cannot
// deliver now, so a later one never passes it.
func (p *messagePump) poll(ctx context.Context) {
	r := p.relay
	p.acknowledge(ctx, false)
	if r.leaseLost.Load() {
		return
	}

	var pending dash.ChatMessages
	err := r.call(ctx, false, func(call context.Context) (err error) {
		pending, err = r.supervisor.Link.FetchChatMessages(call, r.taskID, r.claimID)
		return err
	})
	if err != nil {
		if !r.noteLeaseLost(err) && ctx.Err() == nil {
			r.say("could not read the chat's messages, will try again: %v", err)
		}
		return
	}

	p.noteInterrupt(pending.Interrupt)
	for _, message := range pending.Messages {
		if p.isKnown(message.ID) {
			continue
		}
		if !p.deliver(ctx, message) {
			return
		}
	}
}

// noteInterrupt writes an interrupt the owner asked for to the runner, and
// keeps it for the next poll when the runner's queue is full, because Dash
// tells it once.
func (p *messagePump) noteInterrupt(asked bool) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.interrupt = p.interrupt || asked
	if !p.interrupt {
		return
	}
	if err := p.runner.send(interruptLine{Type: "interrupt"}); err != nil {
		p.relay.say("could not write the interrupt, will try again: %v", err)
		return
	}
	p.interrupt = false
}

func (p *messagePump) isKnown(id string) bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	_, known := p.known[id]
	return known
}

// deliver writes the message, with its images, to the runner, and answers
// whether the pump may go on to the next one.
func (p *messagePump) deliver(ctx context.Context, message dash.ChatMessage) bool {
	r := p.relay

	line, built := p.stalledLine(message.ID)
	if !built {
		images, err := p.images(ctx, message)
		if err != nil {
			if !r.noteLeaseLost(err) && ctx.Err() == nil {
				r.say("could not download the images of message %s, will try again: %v", message.ID, err)
			}
			return false
		}
		line = messageLine{Type: "message", ID: message.ID, Text: message.Text, Images: images}
	}

	p.mu.Lock()
	defer p.mu.Unlock()
	if err := p.runner.send(line); err != nil {
		if errors.Is(err, errOutboxFull) {
			p.stalled = &line
			return false
		}
		r.say("could not write message %s to the runner: %v", message.ID, err)
		return false
	}
	p.stalled = nil
	p.known[message.ID] = struct{}{}
	return true
}

// stalledLine answers the line already built for the message, when the runner's
// queue was full the last time it was sent, so its images are not downloaded
// again while it waits for room.
func (p *messagePump) stalledLine(id string) (messageLine, bool) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.stalled == nil || p.stalled.ID != id {
		return messageLine{}, false
	}
	return *p.stalled, true
}

// acknowledge tells Dash the messages the runner confirmed. A message Dash was
// not told stays confirmed, to be told with the next poll. With retry set it
// tries again, as many times as a result does, which a pump that is ending
// needs because there is no next poll.
func (p *messagePump) acknowledge(ctx context.Context, retry bool) {
	r := p.relay
	for attempt := range resultAttempts {
		p.mu.Lock()
		ids := slices.Clone(p.confirmed)
		p.mu.Unlock()
		if len(ids) == 0 || r.leaseLost.Load() {
			return
		}

		err := r.call(ctx, retry, func(call context.Context) error {
			return r.supervisor.Link.AckChatMessages(call, r.taskID, r.claimID, ids)
		})

		switch {
		case err == nil || r.noteLeaseLost(err):
			p.settle(ids)
			return
		case !retry || attempt == resultAttempts-1:
			r.say("could not acknowledge the chat's messages: %v", err)
			return
		case !sleep(ctx, r.supervisor.resultRetry()):
			return
		}
	}
}

// settle drops the acknowledged messages from those still to be told.
func (p *messagePump) settle(ids []string) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.confirmed = slices.DeleteFunc(p.confirmed, func(id string) bool { return slices.Contains(ids, id) })
}

// flush acknowledges what the runner confirmed, once the pump has stopped.
func (p *messagePump) flush(ctx context.Context) {
	p.acknowledge(ctx, true)
}
