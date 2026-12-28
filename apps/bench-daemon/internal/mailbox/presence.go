package mailbox

import (
	"context"
	"encoding/json"
	"fmt"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/atomicfile"
)

const (
	awayCacheMode = 0o600

	// isoMilliseconds is how the hooks' relay writes a time: UTC, to the millisecond.
	isoMilliseconds = "2006-01-02T15:04:05.000Z"
)

// awayCache is the content of away.json, the same the hooks' relay writes: the
// flag, when the owner last changed it, and when the sender last heard from
// Dash, so a reader can tell a stale answer.
type awayCache struct {
	Away      bool    `json:"away"`
	UpdatedAt *string `json:"updatedAt"`
	FetchedAt string  `json:"fetchedAt"`
}

// reading is the flag as Dash last reported it.
type reading struct {
	away      bool
	updatedAt *string
}

// refreshPresence asks Dash whether the owner is away and rewrites the cache.
// It presents the ETag of the last reading, and an answer that nothing changed
// only renews fetchedAt, with the last reading. With no reading yet nothing is
// written, and a failed ask leaves the file as it was.
func (p *Poller) refreshPresence(ctx context.Context) error {
	presence, err := p.Link.FetchPresence(ctx, p.etag)
	if err != nil {
		return err
	}

	if !presence.NotModified {
		p.etag = presence.ETag
		p.last = &reading{away: presence.Away, updatedAt: presence.UpdatedAt}
	}
	if p.last == nil {
		return nil
	}

	content, err := json.Marshal(awayCache{
		Away:      p.last.away,
		UpdatedAt: p.last.updatedAt,
		FetchedAt: p.now().UTC().Format(isoMilliseconds),
	})
	if err != nil {
		return fmt.Errorf("encode the away cache: %w", err)
	}
	p.cacheForRuns(content)
	return atomicfile.Write(p.AwayCache, content, awayCacheMode)
}

// cacheForRuns gives each live task run the reading too. A run whose cache
// cannot be written is logged and does not fail the poll.
func (p *Poller) cacheForRuns(content []byte) {
	if p.Runs == nil {
		return
	}
	if err := p.Runs.CacheAway(content); err != nil {
		p.logRelay("could not tell a task run whether the owner is away: %v", err)
	}
}
