package mailbox

import (
	"sync"
	"sync/atomic"
)

// Holding says whether this process holds the single-sender claim right now.
// The Forwarder sets it as it takes the claim and clears it as it loses or
// gives the claim up, and the Poller asks Dash only while it is set, so a
// process that is not the bench's sender makes no request for it. It is safe
// for concurrent use, and a nil *Holding is never set.
type Holding struct {
	held atomic.Bool

	once sync.Once
	wake chan struct{}
}

func (h *Holding) signal() chan struct{} {
	h.once.Do(func() { h.wake = make(chan struct{}, 1) })
	return h.wake
}

// Wake receives a value when the claim becomes held, so a waiting Poller asks
// at once instead of out its pace. A nil *Holding never wakes.
func (h *Holding) Wake() <-chan struct{} {
	if h == nil {
		return nil
	}
	return h.signal()
}

// Set records whether the claim is held.
func (h *Holding) Set(held bool) {
	if h == nil {
		return
	}
	if !h.held.Swap(held) && held {
		select {
		case h.signal() <- struct{}{}:
		default:
		}
	}
}

// Held reports whether the claim is held.
func (h *Holding) Held() bool {
	return h != nil && h.held.Load()
}
