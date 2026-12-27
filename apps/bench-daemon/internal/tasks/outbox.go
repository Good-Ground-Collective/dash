package tasks

import (
	"errors"
	"fmt"
	"sync"
)

// maxQueuedBytes bounds the lines waiting for a runner's stdin, images
// included: a message carries up to four images of 5 MiB, base64 encoded, so
// the bound lets a couple of full messages wait for a runner that reads slowly.
const maxQueuedBytes = 64 << 20

// errOutboxFull means the lines waiting for the runner hold as many bytes as
// they may, so the line was not queued and is to be sent again later.
var errOutboxFull = errors.New("queue a line for the runner: too many bytes waiting")

// outbox holds the lines waiting to be written to a runner's stdin, bounded by
// their total size and not by their number, so a stream of small lines is never
// refused while one large line waits.
type outbox struct {
	mu sync.Mutex
	// start is the runner's start line while it waits, which is written before
	// any other.
	start  []byte
	lines  [][]byte
	queued int
	wake   chan struct{}
}

func newOutbox() *outbox { return &outbox{wake: make(chan struct{}, 1)} }

// push queues the line behind the lines waiting. It answers errOutboxFull when
// the queue would hold more than maxQueuedBytes, and an error for a line that
// could never fit.
func (o *outbox) push(line []byte) error {
	if len(line) > maxQueuedBytes {
		return fmt.Errorf("queue a line for the runner: it is %d bytes, over %d", len(line), maxQueuedBytes)
	}

	o.mu.Lock()
	defer o.mu.Unlock()
	if o.queued+len(line) > maxQueuedBytes {
		return errOutboxFull
	}
	o.lines = append(o.lines, line)
	o.queued += len(line)
	o.notify()
	return nil
}

// pushStart queues the start line whatever its size. A runner takes no other
// line before it.
func (o *outbox) pushStart(line []byte) {
	o.mu.Lock()
	defer o.mu.Unlock()
	o.start = line
	o.queued += len(line)
	o.notify()
}

// pushFirst queues the line ahead of the lines waiting and whatever their size,
// behind only a start line not yet written, for a line that must reach the runner
// whatever is queued, as a cancel must.
func (o *outbox) pushFirst(line []byte) {
	o.mu.Lock()
	defer o.mu.Unlock()
	o.lines = append([][]byte{line}, o.lines...)
	o.queued += len(line)
	o.notify()
}

func (o *outbox) notify() {
	select {
	case o.wake <- struct{}{}:
	default:
	}
}

// next answers the start line or else the line at the front, waiting for one
// until stop closes, when it answers false.
func (o *outbox) next(stop <-chan struct{}) ([]byte, bool) {
	for {
		o.mu.Lock()
		if o.start != nil || len(o.lines) > 0 {
			line := o.take()
			o.queued -= len(line)
			o.mu.Unlock()
			return line, true
		}
		o.mu.Unlock()

		select {
		case <-o.wake:
		case <-stop:
			return nil, false
		}
	}
}

// take removes the line to write next. The caller holds mu and has seen that one
// waits.
func (o *outbox) take() []byte {
	if line := o.start; line != nil {
		o.start = nil
		return line
	}
	line := o.lines[0]
	o.lines[0] = nil
	o.lines = o.lines[1:]
	return line
}
