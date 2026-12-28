package tasks

import (
	"bufio"
	"encoding/json"
	"fmt"
	"io"
	"slices"
	"sync"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/redact"
)

const (
	maxLineBytes   = 1 << 20
	stderrTailSize = 8 << 10
	// pipeDelay is how long a runner's output may stay open once it has ended.
	pipeDelay = 2 * time.Second

	// maxWaitingBytes is how much the runner may write while the daemon waits on
	// Dash before the reading of its lines waits too.
	maxWaitingBytes = 8 << 20
	// lineOverhead is what a waiting line counts for besides its bytes, so that
	// short and empty lines are limited too.
	lineOverhead = 128
)

// lineEvent is one line of the runner's stdout, decoded, or why it could not be.
// The line is nil for a type the daemon does not know, which is still output.
type lineEvent struct {
	line any
	err  error
	// readAt is when the line was read, which can be well before it is handled.
	readAt time.Time
	size   int
}

// cost is what the line counts for while it waits.
func (e lineEvent) cost() int { return e.size + lineOverhead }

// runnerProcess is a running runner, wherever it runs.
type runnerProcess interface {
	send(line any) error
	sendStart(line any) error
	sendFirst(line any) error
	// kill ends the runner and what it started, without waiting for it.
	kill() error
	// wait waits for the runner, whose output has ended, to be over, and answers
	// why anything of it could not be stopped.
	wait() error
	pipes() *runnerPipes
	// exitError says how the runner ended, after wait, and is nil for one that
	// ended well.
	exitError() error
}

// runnerPipes are a runner's input and output. Its lines arrive on lines until
// its stdout ends.
type runnerPipes struct {
	stderr tailBuffer
	lines  chan lineEvent

	// outbox holds the lines waiting to be written. One writer goroutine owns
	// the input, so a runner that does not read it never holds up the caller of
	// send. closing stops the writer.
	outbox  *outbox
	closing chan struct{}
}

func newRunnerPipes(secrets redact.Replacer) runnerPipes {
	return runnerPipes{
		stderr:  tailBuffer{secrets: secrets},
		lines:   make(chan lineEvent),
		outbox:  newOutbox(),
		closing: make(chan struct{}),
	}
}

func (p *runnerPipes) pipes() *runnerPipes { return p }

// read decodes stdout and queues its lines, with a goroutine of workers for
// each of the two.
func (p *runnerPipes) read(workers *sync.WaitGroup, stdout io.Reader) {
	read := make(chan lineEvent)
	workers.Go(func() {
		defer close(read)
		readLines(stdout, read)
	})
	workers.Go(func() { queueLines(read, p.lines) })
}

// readLines decodes the runner's stdout until it ends. A line over the limit
// ends the reading, and the rest is drained so the runner never blocks on it.
func readLines(stdout io.Reader, lines chan<- lineEvent) {
	scanner := bufio.NewScanner(stdout)
	scanner.Buffer(make([]byte, 0, 64<<10), maxLineBytes)
	for scanner.Scan() {
		line, err := decodeLine(scanner.Bytes())
		lines <- lineEvent{line: line, err: err, readAt: time.Now(), size: len(scanner.Bytes())}
	}
	if err := scanner.Err(); err != nil {
		lines <- lineEvent{err: fmt.Errorf("read the runner's output: %w", err)}
	}
	if _, err := io.Copy(io.Discard, stdout); err != nil {
		lines <- lineEvent{err: fmt.Errorf("drain the runner's output: %w", err)}
	}
}

// queueLines passes on what is read in order and closes handled after the last.
// It keeps taking lines while none is being handled, so that each is stamped
// when the runner wrote it, until maxWaitingBytes of them wait.
func queueLines(read <-chan lineEvent, handled chan<- lineEvent) {
	defer close(handled)

	var waiting []lineEvent
	size := 0
	for read != nil || len(waiting) > 0 {
		var next lineEvent
		var pass chan<- lineEvent
		if len(waiting) > 0 {
			next, pass = waiting[0], handled
		}
		take := read
		if size >= maxWaitingBytes {
			take = nil
		}

		select {
		case event, open := <-take:
			if !open {
				read = nil
				continue
			}
			waiting = append(waiting, event)
			size += event.cost()
		case pass <- next:
			waiting[0] = lineEvent{}
			waiting = waiting[1:]
			size -= next.cost()
		}
	}
}

// send queues one protocol line for the runner's stdin and never waits for the
// runner to read it. The queue is bounded by the bytes waiting, so a line is
// refused only while a great many bytes are, and can be sent again.
func (p *runnerPipes) send(line any) error {
	encoded, err := encodeLine(line)
	if err != nil {
		return err
	}
	return p.outbox.push(encoded)
}

// sendStart queues the start line, which the runner reads before any other.
func (p *runnerPipes) sendStart(line any) error {
	encoded, err := encodeLine(line)
	if err != nil {
		return err
	}
	p.outbox.pushStart(encoded)
	return nil
}

// sendFirst queues one protocol line ahead of those waiting, behind only a start
// line not yet written, whatever the queue holds, for a line that must not wait
// behind messages, such as a cancel.
func (p *runnerPipes) sendFirst(line any) error {
	encoded, err := encodeLine(line)
	if err != nil {
		return err
	}
	p.outbox.pushFirst(encoded)
	return nil
}

func encodeLine(line any) ([]byte, error) {
	encoded, err := json.Marshal(line)
	if err != nil {
		return nil, fmt.Errorf("encode a runner line: %w", err)
	}
	return append(encoded, '\n'), nil
}

// writeLines writes the queued lines to stdin until the runner is closed or a
// write fails, which means the runner is gone or its input was closed.
func (p *runnerPipes) writeLines(stdin io.Writer) {
	for {
		encoded, ok := p.outbox.next(p.closing)
		if !ok {
			return
		}
		if _, err := stdin.Write(encoded); err != nil {
			return
		}
	}
}

// tailBuffer keeps the last stderrTailSize bytes written to it, with secrets
// masked. It holds the secrets' overlap of extra bytes in front of the tail, so
// a value that starts before the tail does is still whole when it is masked.
type tailBuffer struct {
	secrets redact.Replacer
	data    []byte
	dropped bool
}

func (b *tailBuffer) Write(p []byte) (int, error) {
	b.data = append(b.data, p...)
	if extra := len(b.data) - stderrTailSize - b.secrets.Overlap(); extra > 0 {
		b.data = slices.Delete(b.data, 0, extra)
		b.dropped = true
	}
	return len(p), nil
}

func (b *tailBuffer) String() string {
	text := string(b.data)
	if b.dropped {
		text = b.secrets.WithoutCutFront(text)
	}
	return b.secrets.Redact(text)
}
