package tasks

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"slices"
	"sync"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/redact"
)

const (
	maxLineBytes   = 1 << 20
	stderrTailSize = 8 << 10
	pipeDelay      = 2 * time.Second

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

// child is a running runner process. Its lines arrive on lines until its stdout
// ends, and exited closes once the process has been waited for.
type child struct {
	cmd    *exec.Cmd
	stdin  io.WriteCloser
	stderr tailBuffer
	lines  chan lineEvent
	exited chan struct{}

	// outbox holds the lines waiting to be written. One writer goroutine owns
	// stdin, so a runner that does not read it never holds up the caller of
	// send. closing stops the writer.
	outbox  *outbox
	closing chan struct{}

	// release cancels the context the process runs under, which ends it.
	release context.CancelFunc

	waitErr  error
	closeErr error
	workers  sync.WaitGroup
}

// startChild starts node running script in dir with env, in its own process
// group, with its stdout read line by line and secrets masked in its stderr. The
// process runs under its own context, which ends with the child and not with
// ctx: stopping the daemon leaves the runner to wind down, and kill is what ends
// it.
func startChild(ctx context.Context, node, script, dir string, env []string, secrets redact.Replacer) (*child, error) {
	runCtx, release := context.WithCancel(context.WithoutCancel(ctx))
	c := &child{
		cmd:     exec.CommandContext(runCtx, node, script),
		release: release,
		stderr:  tailBuffer{secrets: secrets},
		lines:   make(chan lineEvent),
		exited:  make(chan struct{}),

		outbox:  newOutbox(),
		closing: make(chan struct{}),
	}
	c.cmd.Dir = dir
	c.cmd.Env = env
	c.cmd.Stderr = &c.stderr
	c.cmd.WaitDelay = pipeDelay
	c.cmd.Cancel = func() error { return killProcessGroup(c.cmd) }
	inOwnProcessGroup(c.cmd)

	stdout, written := io.Pipe()
	c.cmd.Stdout = written

	stdin, err := c.cmd.StdinPipe()
	if err != nil {
		release()
		return nil, fmt.Errorf("open the runner's input: %w", err)
	}
	c.stdin = stdin

	if err := c.cmd.Start(); err != nil {
		release()
		return nil, errors.Join(fmt.Errorf("start the runner: %w", err), written.Close())
	}

	c.workers.Go(func() {
		c.waitErr = c.cmd.Wait()
		c.closeErr = written.Close()
		close(c.exited)
	})
	c.workers.Go(c.writeLines)
	read := make(chan lineEvent)
	c.workers.Go(func() {
		defer close(read)
		readLines(stdout, read)
	})
	c.workers.Go(func() { queueLines(read, c.lines) })
	return c, nil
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
func (c *child) send(line any) error {
	encoded, err := encodeLine(line)
	if err != nil {
		return err
	}
	return c.outbox.push(encoded)
}

// sendStart queues the start line, which the runner reads before any other.
func (c *child) sendStart(line any) error {
	encoded, err := encodeLine(line)
	if err != nil {
		return err
	}
	c.outbox.pushStart(encoded)
	return nil
}

// sendFirst queues one protocol line ahead of those waiting, behind only a start
// line not yet written, whatever the queue holds, for a line that must not wait
// behind messages, such as a cancel.
func (c *child) sendFirst(line any) error {
	encoded, err := encodeLine(line)
	if err != nil {
		return err
	}
	c.outbox.pushFirst(encoded)
	return nil
}

func encodeLine(line any) ([]byte, error) {
	encoded, err := json.Marshal(line)
	if err != nil {
		return nil, fmt.Errorf("encode a runner line: %w", err)
	}
	return append(encoded, '\n'), nil
}

// writeLines writes the queued lines to stdin until the child is closed or a
// write fails, which means the runner is gone or its input was closed.
func (c *child) writeLines() {
	for {
		encoded, ok := c.outbox.next(c.closing)
		if !ok {
			return
		}
		if _, err := c.stdin.Write(encoded); err != nil {
			return
		}
	}
}

func (c *child) pid() int { return c.cmd.Process.Pid }

// kill ends the runner's process group and cancels the context it runs under.
// A group with no member left is not an error.
func (c *child) kill() error {
	err := killProcessGroup(c.cmd)
	c.release()
	return err
}

// wait waits for the process and both readers to finish, then kills what the
// runner left running.
func (c *child) wait() error {
	<-c.exited
	close(c.closing)
	inputErr := c.stdin.Close()
	if errors.Is(inputErr, os.ErrClosed) {
		inputErr = nil
	}
	c.workers.Wait()
	return errors.Join(c.closeErr, inputErr, c.kill())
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
