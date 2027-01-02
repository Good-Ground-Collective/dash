package tasks

import (
	"context"
	"errors"
	"sync"
	"sync/atomic"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
)

// chatRelay carries a chat's conversation between Dash and one runner life,
// off the loop that reads the runner's output: it moves the owner's messages
// down, acknowledging each to Dash once the runner has queued it, and moves the
// agent's text up, as deltas that may be dropped and as transcript lines that
// are not, and what the session offers, of which only the latest counts. It
// lives for as long as the claim and the runner do.
type chatRelay struct {
	supervisor *Supervisor
	taskID     string
	claimID    string

	messages   *messagePump
	deltas     *deltaSender
	transcript *transcriptSender
	options    *sessionOptionsSender

	// leaseLost says Dash no longer holds the claim, so every call it would
	// make is refused.
	leaseLost atomic.Bool

	stopPolling context.CancelFunc
	closed      chan struct{}
	workers     sync.WaitGroup
}

// newChatRelay makes the relay of a claimed chat for its runner. With
// restoreModel set, the first message written to the runner names the default
// model unless it names one itself.
func newChatRelay(s *Supervisor, taskID, claimID string, runner runnerProcess, restoreModel bool) *chatRelay {
	r := &chatRelay{supervisor: s, taskID: taskID, claimID: claimID, closed: make(chan struct{})}
	r.messages = &messagePump{relay: r, runner: runner, restoreModel: restoreModel, known: map[string]struct{}{}, wake: make(chan struct{}, 1)}
	r.deltas = &deltaSender{relay: r, wake: make(chan struct{}, 1)}
	r.transcript = &transcriptSender{relay: r, wake: make(chan struct{}, 1), nextSeq: 1}
	r.options = &sessionOptionsSender{relay: r, wake: make(chan struct{}, 1)}
	return r
}

// start starts the relay's goroutines, which end when finish is called or ctx
// ends.
func (r *chatRelay) start(ctx context.Context) {
	polling, stop := context.WithCancel(ctx)
	r.stopPolling = stop

	r.workers.Go(func() { r.messages.run(polling) })
	r.workers.Go(func() { r.deltas.run(polling) })
	r.workers.Go(func() { r.transcript.run(ctx) })
	r.workers.Go(func() { r.options.run(ctx) })
}

// note takes a line the runner wrote, if it is one the relay carries. It never
// waits, so the loop reading the runner's output is never held up. A relay that
// is nil, as a research task's is, takes nothing.
func (r *chatRelay) note(line any) {
	if r == nil {
		return
	}
	switch line := line.(type) {
	case sessionLine:
		r.options.setModel(line.Model)
	case sessionOptionsLine:
		r.options.setLists(line)
	case turnStartLine:
		r.messages.turnStarted()
	case textDeltaLine:
		r.messages.turnStarted()
		r.deltas.add(line.Text)
	case textLine:
		r.messages.turnStarted()
		r.deltas.discard()
		r.transcript.add(dash.TranscriptEntry{Role: "agent", Text: line.Text})
	case toolLine:
		r.messages.turnStarted()
		r.transcript.add(dash.TranscriptEntry{Role: "tool", Text: line.Input, ToolName: line.ToolName})
	case messagesWantedLine:
		r.messages.want(line)
	case messageAckLine:
		r.messages.confirm(line.ID)
	}
}

// finish ends the relay once the runner's output has ended. It stops the
// polling and the deltas, then tries to leave Dash with the latest session
// options, every finished line and every message the runner took, which Dash
// needs before it is told the chat is resumable or over: after that, all are
// refused. A nil relay does nothing.
func (r *chatRelay) finish(ctx context.Context) {
	if r == nil {
		return
	}
	r.stopPolling()
	close(r.closed)
	r.workers.Wait()
	r.messages.flush(ctx)
}

// isClosing says whether finish has been called.
func (r *chatRelay) isClosing() bool {
	select {
	case <-r.closed:
		return true
	default:
		return false
	}
}

// noteLeaseLost notes that Dash no longer holds the claim when err says so, and
// answers whether it did.
func (r *chatRelay) noteLeaseLost(err error) bool {
	if !errors.Is(err, dash.ErrTaskLeaseLost) {
		return false
	}
	if !r.leaseLost.Swap(true) {
		r.say("the relay stops: Dash no longer holds this claim")
	}
	return true
}

func (r *chatRelay) say(format string, args ...any) {
	r.supervisor.say("task %s: "+format, append([]any{r.taskID}, args...)...)
}

// call runs one call to Dash with the call timeout, separate from the context's
// cancellation when detached is set, so a relay that is finishing still delivers
// what it has.
func (r *chatRelay) call(ctx context.Context, detached bool, send func(context.Context) error) error {
	if detached {
		ctx = context.WithoutCancel(ctx)
	}
	ctx, cancel := context.WithTimeout(ctx, callTimeout)
	defer cancel()
	return send(ctx)
}
