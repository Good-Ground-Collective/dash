package runscope

import (
	"sync"
	"sync/atomic"
)

// maxLinksSaid is how many links of one run are said before the rest are passed
// over without a word.
const maxLinksSaid = 5

// Gate is what one run's senders ask before they take a file, and where what
// they pass over is said. A run decides how many files it leaves, so what is
// said for one run is bounded. A nil *Gate takes everything and says nothing.
type Gate struct {
	// Read answers the run's scope as it is now, since a session can be bound,
	// and a run marked, while its senders run. Nil means a run on the host.
	Read func() (Scope, error)

	// Log receives what is passed over. Nil discards it.
	Log func(format string, args ...any)

	refused atomic.Bool

	mu    sync.Mutex
	links map[string]struct{}
}

// Scope answers the run's scope. After an error nothing may be taken.
func (g *Gate) Scope() (Scope, error) {
	if g == nil || g.Read == nil {
		return Scope{}, nil
	}
	return g.Read()
}

// Refuse says that what is at path is not the boxed run's to send.
func (g *Gate) Refuse(path string) {
	if g == nil || g.Log == nil || !g.refused.CompareAndSwap(false, true) {
		return
	}
	g.Log("not sending %q, which does not name a session of the boxed run or is not its to send; other such files are refused without saying so", path)
}

// PassOverLink says that a link in place of what is described is not followed,
// once for each, for the first few.
func (g *Gate) PassOverLink(described string) {
	if g == nil || g.Log == nil {
		return
	}
	g.mu.Lock()
	defer g.mu.Unlock()

	if _, said := g.links[described]; said || len(g.links) == maxLinksSaid {
		return
	}
	if g.links == nil {
		g.links = map[string]struct{}{}
	}
	g.links[described] = struct{}{}
	g.Log("not following the link in place of %s", described)
}
