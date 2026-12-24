package tasks

import (
	"context"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
)

// want notes the runner's session can take in the waiting messages, for the
// pump to read them at once.
func (p *messagePump) want(wanted messagesWantedLine) {
	p.mu.Lock()
	p.asks = append(p.asks, wanted.AskID)
	p.idle = wanted.Mode == wantedIdle
	p.mu.Unlock()

	p.nudge()
}

// turnStarted notes the runner is working again, so only the messages to be
// read at once are asked for until it wants the rest.
func (p *messagePump) turnStarted() {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.idle = false
}

// delivered ends the idle wanting once messages reached the runner, unless it
// asked again meanwhile.
func (p *messagePump) delivered() {
	p.mu.Lock()
	defer p.mu.Unlock()
	if len(p.asks) == 0 {
		p.idle = false
	}
}

func (p *messagePump) pollTake() dash.MessageTake {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.idle {
		return dash.TakeAll
	}
	return dash.TakeUrgent
}

// answer reads every waiting message for the runner's asks, and tells it for
// each that the read is over, whether or not it succeeded, so a step is never
// held for a read that already failed.
func (p *messagePump) answer(ctx context.Context) {
	p.mu.Lock()
	asks := p.asks
	p.asks = nil
	p.mu.Unlock()
	if len(asks) == 0 {
		return
	}

	written := p.fetch(ctx, dash.TakeAll)

	p.mu.Lock()
	defer p.mu.Unlock()
	for _, askID := range asks {
		done := messagesDoneLine{Type: "messages.done", Count: written, AskID: askID}
		if err := p.runner.send(done); err != nil {
			p.relay.say("could not tell the runner its messages were read: %v", err)
			return
		}
	}
}
