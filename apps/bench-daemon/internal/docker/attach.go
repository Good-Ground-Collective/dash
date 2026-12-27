package docker

import (
	"cmp"
	"context"
	"encoding/binary"
	"errors"
	"io"
	"net/http"
	"net/url"
	"sync"
	"time"
)

const (
	frameHeaderBytes = 8

	stdoutFrame byte = 1
	stderrFrame byte = 2
	errorFrame  byte = 3

	maxErrorFrameBytes = 4 << 10
)

// Stream is the input and output of an attached container.
type Stream interface {
	// Write sends bytes to the container's stdin.
	io.Writer
	// CloseStdin ends the container's input and leaves its output open.
	CloseStdin() error
	// CopyOutput writes what the container prints to stdout and stderr, either
	// of which may be nil, and returns nil when the output ends.
	CopyOutput(stdout, stderr io.Writer) error
	// Close ends the stream. It may be called more than once, and while another
	// goroutine reads or writes.
	Close() error
}

// attachment is a Stream over the connection the engine hands over.
type attachment struct {
	conn io.ReadWriteCloser
	call request
	// ended answers why the stream's context ended, or nil while it has not.
	ended func() error

	// stopWatching and cancel let go of the context once Close is called.
	stopWatching func() bool
	cancel       context.CancelCauseFunc

	once   sync.Once
	closed error
}

// AttachContainer opens the input and output of a container, which is usually
// done before it starts so that nothing is missed. The stream lives as long as
// ctx.
func (c *Client) AttachContainer(ctx context.Context, container string) (Stream, error) {
	attach, err := c.containerRequest("attach to container", http.MethodPost, container, "/attach")
	if err != nil {
		return nil, err
	}
	attach.query = url.Values{"stream": {"1"}, "stdin": {"1"}, "stdout": {"1"}, "stderr": {"1"}}

	handshake, cancel := context.WithCancelCause(ctx)
	limit := time.AfterFunc(cmp.Or(c.CallTimeout, defaultCallTimeout), func() { cancel(context.DeadlineExceeded) })
	defer limit.Stop()

	conn, err := c.upgrade(handshake, attach)
	if err != nil {
		defer cancel(nil)
		if ctx.Err() == nil && errors.Is(context.Cause(handshake), context.DeadlineExceeded) {
			return nil, attach.failure("the engine did not answer in time", context.DeadlineExceeded)
		}
		return nil, err
	}
	stream := &attachment{conn: conn, call: attach, ended: ctx.Err, cancel: cancel}
	stream.stopWatching = context.AfterFunc(ctx, stream.hangUp)
	return stream, nil
}

func (c *Client) upgrade(ctx context.Context, r request) (io.ReadWriteCloser, error) {
	out, err := c.newRequest(ctx, r)
	if err != nil {
		return nil, err
	}
	out.Header.Set("Connection", "Upgrade")
	out.Header.Set("Upgrade", "tcp")
	response, err := c.http.Do(out)
	if err != nil {
		return nil, r.transportFailure(ctx, err)
	}
	if response.StatusCode != http.StatusSwitchingProtocols {
		defer func() { _ = response.Body.Close() }()
		return nil, r.refusal(response)
	}
	conn, ok := response.Body.(io.ReadWriteCloser)
	if !ok {
		_ = response.Body.Close()
		return nil, r.failure("the engine did not hand over the connection")
	}
	return conn, nil
}

// connectionFailure says why the handed over connection failed, without the
// error that names its socket.
func (a *attachment) connectionFailure(op string) *Error {
	if reason := a.ended(); reason != nil {
		return &Error{Op: op, Message: "the stream's context ended", causes: []error{reason}}
	}
	return &Error{Op: op, Message: "the connection to the engine failed", causes: []error{ErrUnavailable}}
}

func (a *attachment) Write(p []byte) (int, error) {
	n, err := a.conn.Write(p)
	if err != nil {
		return n, a.connectionFailure("write container input")
	}
	return n, nil
}

func (a *attachment) CloseStdin() error {
	half, ok := a.conn.(interface{ CloseWrite() error })
	if !ok || half.CloseWrite() != nil {
		return a.connectionFailure("close container input")
	}
	return nil
}

// CopyOutput splits the stream the engine multiplexes, where each frame is a
// header naming the stream and the length, then that many bytes.
func (a *attachment) CopyOutput(stdout, stderr io.Writer) error {
	const op = "read container output"
	source := &connectionReader{attachment: a, op: op}
	header := make([]byte, frameHeaderBytes)
	for {
		if _, err := io.ReadFull(source, header); err != nil {
			return a.outputEnd(op, err)
		}
		length := int64(binary.BigEndian.Uint32(header[4:]))
		if header[1] != 0 || header[2] != 0 || header[3] != 0 {
			return a.call.failure("the engine sent output with a malformed header")
		}

		var target io.Writer
		switch header[0] {
		case stdoutFrame:
			target = stdout
		case stderrFrame:
			target = stderr
		case errorFrame:
			said, _ := io.ReadAll(io.LimitReader(source, min(length, maxErrorFrameBytes)))
			return a.call.failure(newScrubber(a.call.secrets).message(string(said)))
		default:
			return a.call.failure("the engine sent output of an unknown kind")
		}
		if target == nil {
			target = io.Discard
		}

		copied, err := io.CopyN(target, source, length)
		if copied < length && errors.Is(err, io.EOF) {
			return a.outputEnd(op, io.ErrUnexpectedEOF)
		}
		if err != nil {
			return a.outputEnd(op, err)
		}
	}
}

// outputEnd is what CopyOutput returns when err stopped it. An end between two
// frames is how output normally ends.
func (a *attachment) outputEnd(op string, err error) error {
	var failed *Error
	switch {
	case a.ended() != nil:
		return a.connectionFailure(op)
	case errors.Is(err, io.EOF):
		return nil
	case errors.As(err, &failed):
		return failed
	case errors.Is(err, io.ErrUnexpectedEOF):
		return &Error{Op: op, Message: "the output was cut short", causes: []error{io.ErrUnexpectedEOF}}
	default:
		return &Error{Op: op, Message: "the output could not be written", causes: []error{err}}
	}
}

func (a *attachment) Close() error {
	a.stopWatching()
	a.hangUp()
	a.cancel(nil)
	return a.closed
}

// hangUp closes the connection, once.
func (a *attachment) hangUp() {
	a.once.Do(func() {
		if a.conn.Close() != nil {
			a.closed = a.connectionFailure("close the attached stream")
		}
	})
}

// connectionReader reads the connection, so that its failures are told apart
// from those of the writers the output goes to.
type connectionReader struct {
	attachment *attachment
	op         string
}

func (r *connectionReader) Read(p []byte) (int, error) {
	n, err := r.attachment.conn.Read(p)
	if err == nil || errors.Is(err, io.EOF) {
		return n, err
	}
	return n, r.attachment.connectionFailure(r.op)
}
