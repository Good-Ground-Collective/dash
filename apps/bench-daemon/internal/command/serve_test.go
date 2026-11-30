package command_test

import (
	"bytes"
	"context"
	"strings"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dashtest"
)

type cancelAfterWrite struct {
	buffer *bytes.Buffer
	cancel context.CancelFunc
}

func (w *cancelAfterWrite) Write(p []byte) (int, error) {
	defer w.cancel()
	return w.buffer.Write(p)
}

func TestServeConnectsWithThePairedKey(t *testing.T) {
	server := newServer(t, dashtest.Options{})
	b := newBench(t, server)
	if err := b.daemon.Pair(t.Context(), server.URL); err != nil {
		t.Fatalf("Pair() failed: %v", err)
	}
	b.out.Reset()
	ctx, cancel := context.WithCancel(t.Context())
	b.daemon.Out = &cancelAfterWrite{buffer: b.out, cancel: cancel}

	if err := b.daemon.Serve(ctx); err != nil {
		t.Fatalf("Serve() failed: %v", err)
	}

	if ctx.Err() == nil {
		t.Error("Serve() returned before it was told to stop")
	}
	if got := b.out.String(); !strings.Contains(got, "watching 2 processes, sampling every 30 seconds") {
		t.Errorf("Serve() output = %q, want the config Dash sent", got)
	}
}

func TestServeKeepsRunningUntilStopped(t *testing.T) {
	server := newServer(t, dashtest.Options{})
	b := newBench(t, server)
	if err := b.daemon.Pair(t.Context(), server.URL); err != nil {
		t.Fatalf("Pair() failed: %v", err)
	}
	ctx, cancel := context.WithCancel(t.Context())
	t.Cleanup(cancel)
	served := make(chan error, 1)
	connected := make(chan struct{})
	b.daemon.Out = &signalAfterWrite{buffer: b.out, written: connected}

	go func() { served <- b.daemon.Serve(ctx) }()
	<-connected

	select {
	case err := <-served:
		t.Fatalf("Serve() returned %v while it should keep running", err)
	case <-time.After(100 * time.Millisecond):
	}

	cancel()
	if err := <-served; err != nil {
		t.Errorf("Serve() after stop = %v, want nil", err)
	}
}

type signalAfterWrite struct {
	buffer  *bytes.Buffer
	written chan struct{}
}

func (w *signalAfterWrite) Write(p []byte) (int, error) {
	defer close(w.written)
	return w.buffer.Write(p)
}
