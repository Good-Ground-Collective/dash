package missions

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/activity"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/atomicfile"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/mailbox"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const (
	defaultMemoryInterval = 5 * time.Second
	defaultMemoryTick     = time.Second
)

// MemoryKeeper keeps a local copy of the recall set of each mission a live
// session on this bench runs, in <Dir>/<scope name>.json, for agents that hold
// no Dash credential to read. It looks at the scope records every Tick and
// fetches a scope it has no copy of at once; a scope it knows is fetched again
// when Interval has passed, with the stored ETag. A failed fetch is logged and
// leaves the last copy in place. A copy whose scope no live session runs is
// deleted. It fetches nothing while the claim is not held.
type MemoryKeeper struct {
	// Records is the folder the hooks write scope records into.
	Records string

	// Dir is the folder the copies live in. It is created when Run starts.
	Dir string

	// Sessions says which sessions are still at work.
	Sessions *activity.Tracker

	// Holding is the single-sender claim; the keeper fetches only while it is held.
	Holding *mailbox.Holding

	// Fetch asks Dash for one mission's recall set, presenting etag when not empty.
	Fetch func(ctx context.Context, repository, kind, id, etag string) (dash.MissionMemory, error)

	// Out receives each problem once, and RelayLog does too when set.
	Out      io.Writer
	RelayLog func(now time.Time, format string, args ...any)

	// Interval is the least time between two fetches of one scope. Default 5 seconds.
	Interval time.Duration

	// Tick is how often the keeper looks for scopes that are due. Default one second.
	Tick time.Duration

	// Now is the current time. A nil Now means time.Now.
	Now func() time.Time

	known map[string]*memoryCopy
}

// memoryCopy is what the keeper holds of one scope between passes.
type memoryCopy struct {
	file      memoryFile
	fetchedAt time.Time
	failing   bool
}

// memoryFile is the copy as written to disk. Memory is the mission-memory
// contract exactly as Mission Control sent it.
type memoryFile struct {
	FetchedAt string                    `json:"fetchedAt"`
	Scope     standards.MissionScopeKey `json:"scope"`
	ETag      string                    `json:"etag"`
	Memory    json.RawMessage           `json:"memory"`
}

// memoryTarget is one scope a live session runs, with the values Dash is asked about.
type memoryTarget struct {
	name       string
	key        standards.MissionScopeKey
	repository string
	kind       string
	id         string
}

// Run keeps the copies until ctx ends, which is not an error.
func (k *MemoryKeeper) Run(ctx context.Context) {
	k.known = map[string]*memoryCopy{}
	if err := os.MkdirAll(k.Dir, 0o700); err != nil {
		k.log("could not create the mission memory folder %s: %v", k.Dir, err)
	}

	for {
		if k.Holding.Held() {
			k.pass(ctx)
		}
		if !k.sleep(ctx) {
			return
		}
	}
}

func (k *MemoryKeeper) sleep(ctx context.Context) bool {
	timer := time.NewTimer(orDefault(k.Tick, defaultMemoryTick))
	defer timer.Stop()

	select {
	case <-ctx.Done():
	case <-timer.C:
	}
	return ctx.Err() == nil
}

func (k *MemoryKeeper) pass(ctx context.Context) {
	targets := k.targets()
	current := map[string]bool{}
	for _, target := range targets {
		current[target.name] = true
	}

	for _, target := range targets {
		if ctx.Err() != nil || !k.Holding.Held() {
			return
		}
		k.refresh(ctx, target)
	}
	k.discard(current)
}

// targets lists each distinct scope a live session runs.
func (k *MemoryKeeper) targets() []memoryTarget {
	seen := map[string]bool{}
	var targets []memoryTarget
	for _, record := range ReadRecords(k.Records) {
		if !k.Sessions.Seen(record.Harness, record.SessionID) {
			continue
		}
		key, ok := standards.MissionScopeKeyOf(record.Kind, record.ID, record.Repository)
		if !ok || seen[key.Name()] {
			continue
		}
		seen[key.Name()] = true
		targets = append(targets, memoryTarget{
			name: key.Name(), key: key,
			repository: record.Repository, kind: record.Kind, id: record.ID,
		})
	}
	return targets
}

func (k *MemoryKeeper) refresh(ctx context.Context, target memoryTarget) {
	held, ok := k.known[target.name]
	if !ok {
		held = &memoryCopy{file: k.readCopy(target)}
		k.known[target.name] = held
	} else if k.now().Sub(held.fetchedAt) < orDefault(k.Interval, defaultMemoryInterval) {
		return
	}
	held.fetchedAt = k.now()

	answer, err := k.Fetch(ctx, target.repository, target.kind, target.id, held.file.ETag)
	if ctx.Err() != nil {
		return
	}
	if err != nil {
		k.fail(target, held, fmt.Sprintf("could not fetch it: %v", err))
		return
	}

	next := memoryFile{Scope: target.key, ETag: answer.ETag, Memory: answer.Body}
	if answer.NotModified {
		next.ETag, next.Memory = held.file.ETag, held.file.Memory
	}
	next.FetchedAt = k.now().UTC().Format(time.RFC3339)

	if err := k.writeCopy(target.name, next); err != nil {
		k.fail(target, held, fmt.Sprintf("could not save it: %v", err))
		return
	}
	held.file = next
	held.failing = false
}

// readCopy loads the copy a former run left, so its ETag can be presented and
// its memory kept on a 304. A copy that does not read is treated as absent.
func (k *MemoryKeeper) readCopy(target memoryTarget) memoryFile {
	raw, err := os.ReadFile(k.path(target.name))
	if err != nil {
		return memoryFile{}
	}
	var stored memoryFile
	if json.Unmarshal(raw, &stored) != nil || stored.ETag == "" || len(stored.Memory) == 0 {
		return memoryFile{}
	}
	return stored
}

func (k *MemoryKeeper) writeCopy(name string, file memoryFile) error {
	raw, err := json.Marshal(file)
	if err != nil {
		return err
	}
	return atomicfile.Write(k.path(name), raw, 0o600)
}

// discard deletes the copies of scopes no live session runs.
func (k *MemoryKeeper) discard(current map[string]bool) {
	for name := range k.known {
		if !current[name] {
			delete(k.known, name)
		}
	}

	entries, err := os.ReadDir(k.Dir)
	if err != nil {
		return
	}
	for _, entry := range entries {
		file := entry.Name()
		name, isCopy := strings.CutSuffix(file, ".json")
		if entry.IsDir() || strings.HasPrefix(file, ".") || !isCopy || current[name] {
			continue
		}
		if err := os.Remove(filepath.Join(k.Dir, file)); err != nil && !errors.Is(err, os.ErrNotExist) {
			k.log("could not delete the mission memory copy %s: %v", file, err)
		}
	}
}

func (k *MemoryKeeper) fail(target memoryTarget, held *memoryCopy, problem string) {
	if held.failing {
		return
	}
	held.failing = true
	k.log("mission memory for %s %s not refreshed: %s", target.kind, target.id, problem)
}

func (k *MemoryKeeper) path(name string) string { return filepath.Join(k.Dir, name+".json") }

func (k *MemoryKeeper) log(format string, args ...any) {
	if k.Out != nil {
		_, _ = fmt.Fprintf(k.Out, format+"\n", args...)
	}
	if k.RelayLog != nil {
		k.RelayLog(k.now(), format, args...)
	}
}

func (k *MemoryKeeper) now() time.Time {
	if k.Now == nil {
		return time.Now()
	}
	return k.Now()
}
