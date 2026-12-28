package missions_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/activity"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/mailbox"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/missions"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

var clockStart = time.Date(2026, 12, 18, 10, 0, 0, 0, time.UTC)

// memoryBench is a MemoryKeeper over scratch folders with a Dash that answers
// from fetch and a clock the test moves.
type memoryBench struct {
	t        *testing.T
	records  string
	dir      string
	sessions *activity.Tracker
	holding  *mailbox.Holding
	out      *syncBuffer

	mu           sync.Mutex
	now          time.Time
	calls        []fetchCall
	rejectedWait time.Duration
	assigned     func() (missions.Assignment, error)
	fetch        func(call fetchCall) (dash.MissionMemory, error)
}

type fetchCall struct {
	repository, kind, id, etag string
}

func newMemoryBench(t *testing.T) *memoryBench {
	t.Helper()

	root := t.TempDir()
	b := &memoryBench{
		t:        t,
		records:  filepath.Join(root, "missions"),
		dir:      filepath.Join(root, "mission-memory"),
		sessions: &activity.Tracker{},
		holding:  &mailbox.Holding{},
		out:      &syncBuffer{},
		now:      clockStart,
	}
	b.sessions.Now = b.clock
	if err := os.MkdirAll(b.records, 0o755); err != nil {
		t.Fatal(err)
	}
	b.holding.Set(true)
	b.fetch = func(fetchCall) (dash.MissionMemory, error) {
		return dash.MissionMemory{Body: json.RawMessage(`{"notes":[]}`), ETag: `"v1"`}, nil
	}
	return b
}

func (b *memoryBench) clock() time.Time {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.now
}

func (b *memoryBench) advance(by time.Duration) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.now = b.now.Add(by)
}

func (b *memoryBench) fetched() []fetchCall {
	b.mu.Lock()
	defer b.mu.Unlock()
	return slices.Clone(b.calls)
}

func (b *memoryBench) setFetch(fetch func(call fetchCall) (dash.MissionMemory, error)) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.fetch = fetch
}

// mission starts a live session for epic id in repository.
func (b *memoryBench) mission(session, id, repository string) {
	b.t.Helper()

	b.record(session, id, repository)
	b.heartbeat(session)
}

// record writes the scope record the hooks leave for a session.
func (b *memoryBench) record(session, id, repository string) {
	b.t.Helper()

	record, err := json.Marshal(map[string]string{
		"sessionId": session, "harness": "claude-code", "kind": "epic", "id": id,
		"cwd": b.records, "repository": repository, "startedAt": "2026-12-05T10:00:00.000Z",
	})
	if err != nil {
		b.t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(b.records, session+".json"), record, 0o600); err != nil {
		b.t.Fatal(err)
	}
}

// heartbeat makes the session count as working.
func (b *memoryBench) heartbeat(session string) {
	b.t.Helper()

	beat := fmt.Sprintf(`{"emittedAt":%q,"payload":{"sessionId":%q,"harness":"claude-code","status":"working"}}`, clockStart.Format(time.RFC3339), session)
	b.sessions.Observe([]json.RawMessage{json.RawMessage(beat)})
}

func (b *memoryBench) run() {
	b.t.Helper()

	keeper := &missions.MemoryKeeper{
		Records:      b.records,
		Dir:          b.dir,
		Sessions:     b.sessions,
		Holding:      b.holding,
		Out:          b.out,
		Interval:     5 * time.Second,
		RejectedWait: b.rejectedWait,
		Tick:         2 * time.Millisecond,
		Now:          b.clock,
		Assigned:     b.assigned,
		Fetch: func(_ context.Context, repository, kind, id, etag string) (dash.MissionMemory, error) {
			call := fetchCall{repository, kind, id, etag}
			b.mu.Lock()
			b.calls = append(b.calls, call)
			fetch := b.fetch
			b.mu.Unlock()
			return fetch(call)
		},
	}

	ctx, cancel := context.WithCancel(b.t.Context())
	done := make(chan struct{})
	go func() {
		keeper.Run(ctx)
		close(done)
	}()
	b.t.Cleanup(func() {
		cancel()
		<-done
	})
}

func (b *memoryBench) path() string {
	b.t.Helper()

	key, ok := standards.MissionScopeKeyOf("epic", "352", "acme/widgets")
	if !ok {
		b.t.Fatal("no scope key")
	}
	return filepath.Join(b.dir, key.Name()+".json")
}

type copyOnDisk struct {
	FetchedAt string                    `json:"fetchedAt"`
	Scope     standards.MissionScopeKey `json:"scope"`
	ETag      string                    `json:"etag"`
	Memory    json.RawMessage           `json:"memory"`
}

func (b *memoryBench) read(path string) (copyOnDisk, bool) {
	b.t.Helper()

	raw, err := os.ReadFile(path)
	if err != nil {
		return copyOnDisk{}, false
	}
	var got copyOnDisk
	if err := json.Unmarshal(raw, &got); err != nil {
		b.t.Fatalf("%s is not JSON: %v", path, err)
	}
	return got, true
}

func (b *memoryBench) waitForCopy(path string, ready func(copyOnDisk) bool) copyOnDisk {
	b.t.Helper()

	deadline := time.Now().Add(20 * time.Second)
	for {
		if got, ok := b.read(path); ok && ready(got) {
			return got
		}
		if time.Now().After(deadline) {
			b.t.Fatalf("timed out waiting for %s", path)
		}
		time.Sleep(2 * time.Millisecond)
	}
}

func (b *memoryBench) waitUntil(what string, condition func() bool) {
	b.t.Helper()

	deadline := time.Now().Add(20 * time.Second)
	for !condition() {
		if time.Now().After(deadline) {
			b.t.Fatalf("timed out waiting for %s", what)
		}
		time.Sleep(2 * time.Millisecond)
	}
}

func anyCopy(copyOnDisk) bool { return true }

func TestMemoryKeeperWritesTheCopyForALiveSessionsScope(t *testing.T) {
	b := newMemoryBench(t)
	b.mission("s1", "352", "acme/widgets")
	b.run()

	got := b.waitForCopy(b.path(), anyCopy)

	want := standards.MissionScopeKey{Repository: "acme/widgets", Kind: "epic", ID: "352"}
	if got.Scope != want || got.ETag != `"v1"` || string(got.Memory) != `{"notes":[]}` || got.FetchedAt != clockStart.Format(time.RFC3339) {
		t.Errorf("copy = %+v, want scope %+v, tag \"v1\", the memory sent and fetchedAt %s", got, want, clockStart.Format(time.RFC3339))
	}
	info, err := os.Stat(b.path())
	if err != nil {
		t.Fatal(err)
	}
	if info.Mode().Perm() != 0o600 {
		t.Errorf("mode = %v, want 0600", info.Mode().Perm())
	}
	if calls := b.fetched(); len(calls) == 0 || calls[0] != (fetchCall{"acme/widgets", "epic", "352", ""}) {
		t.Errorf("first fetch = %+v, want the record's scope with no tag", calls)
	}
}

func TestMemoryKeeperNamesTheFileWithMissionScopeKeyName(t *testing.T) {
	b := newMemoryBench(t)
	b.mission("s1", "352", "ACME/Widgets")
	b.run()

	key, _ := standards.MissionScopeKeyOf("epic", "352", "ACME/Widgets")
	b.waitForCopy(filepath.Join(b.dir, key.Name()+".json"), anyCopy)

	entries, err := os.ReadDir(b.dir)
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 1 || entries[0].Name() != key.Name()+".json" {
		t.Errorf("folder holds %v, want only %s.json", entries, key.Name())
	}
}

func TestMemoryKeeperKeepsMemoryAndETagOn304AndUpdatesFetchedAt(t *testing.T) {
	b := newMemoryBench(t)
	b.setFetch(func(call fetchCall) (dash.MissionMemory, error) {
		if call.etag == `"v1"` {
			return dash.MissionMemory{ETag: call.etag, NotModified: true}, nil
		}
		return dash.MissionMemory{Body: json.RawMessage(`{"notes":[1]}`), ETag: `"v1"`}, nil
	})
	b.mission("s1", "352", "acme/widgets")
	b.run()
	b.waitForCopy(b.path(), anyCopy)

	b.advance(6 * time.Second)
	later := clockStart.Add(6 * time.Second).Format(time.RFC3339)
	got := b.waitForCopy(b.path(), func(c copyOnDisk) bool { return c.FetchedAt == later })

	if got.ETag != `"v1"` || string(got.Memory) != `{"notes":[1]}` {
		t.Errorf("copy after 304 = %+v, want the tag and memory kept", got)
	}
}

func TestMemoryKeeperKeepsTheLastCopyWhenAFetchFails(t *testing.T) {
	b := newMemoryBench(t)
	b.mission("s1", "352", "acme/widgets")
	b.run()
	b.waitForCopy(b.path(), anyCopy)

	b.setFetch(func(fetchCall) (dash.MissionMemory, error) { return dash.MissionMemory{}, errors.New("Dash is down") })
	b.advance(6 * time.Second)
	b.waitUntil("the failure to be logged", func() bool { return strings.Contains(b.out.String(), "Dash is down") })
	if !strings.Contains(b.out.String(), "acme/widgets") {
		t.Errorf("log = %q, want it to name the repository acme/widgets", b.out.String())
	}

	got, ok := b.read(b.path())
	if !ok || got.FetchedAt != clockStart.Format(time.RFC3339) || string(got.Memory) != `{"notes":[]}` {
		t.Errorf("copy after a failed fetch = %+v (found %v), want the last good one", got, ok)
	}
}

func TestMemoryKeeperDeletesTheCopyOfAScopeNoLiveSessionRuns(t *testing.T) {
	b := newMemoryBench(t)
	b.mission("s1", "352", "acme/widgets")
	stray := filepath.Join(b.dir, "epic-0000.json")
	if err := os.MkdirAll(b.dir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(stray, []byte("not json"), 0o600); err != nil {
		t.Fatal(err)
	}
	b.run()
	b.waitForCopy(b.path(), anyCopy)
	b.waitUntil("the stray copy to go", func() bool { _, err := os.Stat(stray); return errors.Is(err, os.ErrNotExist) })

	if err := os.Remove(filepath.Join(b.records, "s1.json")); err != nil {
		t.Fatal(err)
	}
	b.waitUntil("the copy to go", func() bool { _, ok := b.read(b.path()); return !ok })
}

func TestMemoryKeeperFetchesANewScopeWithoutWaitingForTheInterval(t *testing.T) {
	b := newMemoryBench(t)
	b.mission("s1", "352", "acme/widgets")
	b.run()
	b.waitForCopy(b.path(), anyCopy)

	b.mission("s2", "400", "acme/widgets")
	other, _ := standards.MissionScopeKeyOf("epic", "400", "acme/widgets")
	b.waitForCopy(filepath.Join(b.dir, other.Name()+".json"), anyCopy)

	if got := len(b.fetched()); got != 2 {
		t.Errorf("fetched %d times, want once for each scope", got)
	}
}

func TestMemoryKeeperFetchesNothingWhileTheBenchIsNotHeld(t *testing.T) {
	b := newMemoryBench(t)
	b.holding.Set(false)
	b.mission("s1", "352", "acme/widgets")
	b.run()

	time.Sleep(100 * time.Millisecond)
	if got := len(b.fetched()); got != 0 {
		t.Fatalf("fetched %d times while not holding, want none", got)
	}

	b.holding.Set(true)
	b.waitForCopy(b.path(), anyCopy)
}

func TestMemoryKeeperCreatesItsFolderWithNoMissions(t *testing.T) {
	b := newMemoryBench(t)
	b.holding.Set(false)
	b.run()

	b.waitUntil("the folder", func() bool { info, err := os.Stat(b.dir); return err == nil && info.IsDir() })
}

func TestMemoryKeeperKeepsAFormerRunsCopyUntilItsSessionIsSeen(t *testing.T) {
	b := newMemoryBench(t)
	if err := os.MkdirAll(b.dir, 0o755); err != nil {
		t.Fatal(err)
	}
	key := standards.MissionScopeKey{Repository: "acme/widgets", Kind: "epic", ID: "352"}
	former, err := json.Marshal(copyOnDisk{
		FetchedAt: clockStart.Format(time.RFC3339), Scope: key, ETag: `"stored"`, Memory: json.RawMessage(`{"notes":[7]}`),
	})
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(b.path(), former, 0o600); err != nil {
		t.Fatal(err)
	}
	b.record("s1", "352", "acme/widgets")
	b.run()

	time.Sleep(100 * time.Millisecond)
	if _, ok := b.read(b.path()); !ok {
		t.Fatal("the former run's copy was deleted before its session was seen")
	}
	if got := len(b.fetched()); got != 0 {
		t.Fatalf("fetched %d times before the session was seen, want none", got)
	}

	b.heartbeat("s1")
	b.waitUntil("the first fetch", func() bool { return len(b.fetched()) > 0 })
	if first := b.fetched()[0]; first.etag != `"stored"` {
		t.Errorf("first fetch = %+v, want it to present the stored tag", first)
	}
}

func TestMemoryKeeperDeletesAFormerRunsCopyOlderThanTheTrackerWindow(t *testing.T) {
	b := newMemoryBench(t)
	if err := os.MkdirAll(b.dir, 0o755); err != nil {
		t.Fatal(err)
	}
	old := clockStart.Add(-time.Hour).Format(time.RFC3339)
	stale := filepath.Join(b.dir, "epic-1111.json")
	if err := os.WriteFile(stale, []byte(`{"fetchedAt":"`+old+`","etag":"x","memory":{}}`), 0o600); err != nil {
		t.Fatal(err)
	}
	b.run()

	b.waitUntil("the stale copy to go", func() bool { _, err := os.Stat(stale); return errors.Is(err, os.ErrNotExist) })
}

func TestMemoryKeeperPausesAfterDashRejectsTheKey(t *testing.T) {
	b := newMemoryBench(t)
	b.rejectedWait = time.Minute
	b.mission("s1", "352", "acme/widgets")
	b.run()
	want := b.waitForCopy(b.path(), anyCopy)

	b.setFetch(func(fetchCall) (dash.MissionMemory, error) { return dash.MissionMemory{}, dash.ErrKeyRejected })
	b.advance(6 * time.Second)
	b.waitUntil("the rejection to be logged", func() bool { return strings.Contains(b.out.String(), "rejected") })
	before := len(b.fetched())

	for range 3 {
		b.advance(6 * time.Second)
		time.Sleep(30 * time.Millisecond)
	}
	if got := len(b.fetched()); got != before {
		t.Errorf("fetched %d more times during RejectedWait, want none", got-before)
	}
	if got, ok := b.read(b.path()); !ok || got.FetchedAt != want.FetchedAt || string(got.Memory) != string(want.Memory) {
		t.Errorf("copy after the rejection = %+v (found %v), want it untouched", got, ok)
	}
	if got := strings.Count(b.out.String(), "\n"); got != 1 {
		t.Errorf("logged %d lines, want one: %q", got, b.out.String())
	}

	b.advance(time.Minute)
	b.waitUntil("fetching to resume", func() bool { return len(b.fetched()) > before })
}
