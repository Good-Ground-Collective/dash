package docker

import (
	"context"
	"net/http"
	"slices"
	"strconv"
	"time"
)

// CacheLimits bounds a build cache prune. Both are needed.
type CacheLimits struct {
	// KeepBytes is how much cache is left in place.
	KeepBytes int64
	// MinUnused is how long a record must have gone unused to be removed, in
	// whole seconds.
	MinUnused time.Duration
}

// PruneBuildCache removes build cache and answers the bytes freed.
//
// It takes no labels: the engine accepts a label filter on this call and
// ignores it, so the call can remove cache that other people on the machine
// built. Only its limits narrow it. An engine that ignored those too would
// empty the cache, so the call is made only to Docker's own engine, serving the
// pinned API.
func (c *Client) PruneBuildCache(ctx context.Context, limits CacheLimits) (int64, error) {
	const op = "prune the build cache"
	unused := limits.MinUnused.Truncate(time.Second)
	if limits.KeepBytes <= 0 || unused <= 0 {
		return 0, &Error{Op: op, Message: "bytes to keep and a minimum unused age are needed", causes: []error{ErrUnboundedPrune}}
	}
	query, err := filterQuery(op, map[string]map[string]bool{"until": {unused.String(): true}})
	if err != nil {
		return 0, err
	}
	query.Set("keep-storage", strconv.FormatInt(limits.KeepBytes, 10))

	version, err := c.Version(ctx)
	if err != nil {
		return 0, err
	}
	if !slices.Contains(version.Components, "Engine") {
		return 0, &Error{Op: op, Message: "the engine is not Docker's and might ignore the limits", causes: []error{ErrForeignEngine}}
	}
	if err := version.CheckAPI(); err != nil {
		return 0, &Error{Op: op, Message: err.Error(), causes: []error{err}}
	}
	return c.prune(ctx, request{op: op, method: http.MethodPost, path: "/build/prune", query: query})
}
