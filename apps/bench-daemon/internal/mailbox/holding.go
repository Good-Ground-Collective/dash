package mailbox

import "sync/atomic"

// Holding says whether this process holds the single-sender claim right now.
// The Forwarder sets it as it takes the claim and clears it as it loses or
// gives the claim up, and the Poller asks Dash only while it is set, so a
// process that is not the bench's sender makes no request for it. It is safe
// for concurrent use, and a nil *Holding is never set.
type Holding struct {
	held atomic.Bool
}

// Set records whether the claim is held.
func (h *Holding) Set(held bool) {
	if h != nil {
		h.held.Store(held)
	}
}

// Held reports whether the claim is held.
func (h *Holding) Held() bool {
	return h != nil && h.held.Load()
}
