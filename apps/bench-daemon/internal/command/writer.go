package command

import (
	"io"
	"sync"
)

// sharedWriter lets the sampler and the heartbeat forwarder, which run at the
// same time, write their lines to one output without interleaving them.
type sharedWriter struct {
	mu sync.Mutex
	w  io.Writer
}

func (s *sharedWriter) Write(p []byte) (int, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.w.Write(p)
}

// shared returns w when it already serializes its writes, so one run has one
// sharedWriter however many layers hand it on.
func shared(w io.Writer) *sharedWriter {
	if existing, ok := w.(*sharedWriter); ok {
		return existing
	}
	return &sharedWriter{w: w}
}
