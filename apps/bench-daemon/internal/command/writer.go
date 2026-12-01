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
