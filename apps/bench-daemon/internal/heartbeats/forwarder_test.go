package heartbeats_test

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dashtest"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/heartbeats"
)

const apiKey = "dash_bench_TEST"

type rig struct {
	dir    heartbeats.Dir
	server *dashtest.Server
	client *dash.Client
}

func newRig(t *testing.T) rig {
	t.Helper()

	server := dashtest.New(t, dashtest.Options{APIKey: apiKey, BenchID: "bench-7"})
	client, err := dash.New(server.URL, nil)
	if err != nil {
		t.Fatal(err)
	}
	return rig{dir: heartbeats.Dir{Root: t.TempDir()}, server: server, client: client}
}

func (r rig) forwarder() *heartbeats.Forwarder {
	return &heartbeats.Forwarder{
		Dir: r.dir,
		Send: func(ctx context.Context, batch []json.RawMessage) ([]dash.HeartbeatResult, error) {
			return r.client.SendHeartbeats(ctx, "seth-laptop", apiKey, batch)
		},
		PollInterval: 2 * time.Millisecond,
		MinBackoff:   time.Millisecond,
		MaxBackoff:   10 * time.Millisecond,
	}
}

func (r rig) start(t *testing.T, forwarder *heartbeats.Forwarder) (stop func()) {
	t.Helper()

	ctx, cancel := context.WithCancel(t.Context())
	done := make(chan error, 1)
	go func() { done <- forwarder.Run(ctx) }()

	var once bool
	stop = func() {
		if once {
			return
		}
		once = true
		cancel()
		if err := <-done; err != nil {
			t.Errorf("Run() = %v, want nil after it is told to stop", err)
		}
	}
	t.Cleanup(stop)
	return stop
}

func (r rig) appendLines(t *testing.T, session string, from, to int) {
	t.Helper()
	if err := os.MkdirAll(r.dir.Outbox(), 0o755); err != nil {
		t.Fatal(err)
	}

	var lines strings.Builder
	for seq := from; seq <= to; seq++ {
		fmt.Fprintf(&lines, `{"schemaVersion":"1.0","kind":"agent.heartbeat","id":"%s-%d","emittedAt":"2026-11-30T10:00:00Z","payload":{"sessionId":%q,"seq":%d,"harness":"claude-code","status":"working"}}`+"\n", session, seq, session, seq)
	}
	file, err := os.OpenFile(filepath.Join(r.dir.Outbox(), session+".jsonl"), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = file.Close() }()
	if _, err := file.WriteString(lines.String()); err != nil {
		t.Fatal(err)
	}
}

func (r rig) waitForHeartbeats(t *testing.T, count int) {
	t.Helper()
	waitFor(t, fmt.Sprintf("%d heartbeats stored", count), func() bool { return len(r.server.Heartbeats()) >= count })
}

func waitFor(t *testing.T, what string, condition func() bool) {
	t.Helper()
	deadline := time.Now().Add(15 * time.Second)
	for !condition() {
		if time.Now().After(deadline) {
			t.Fatalf("timed out waiting for %s", what)
		}
		time.Sleep(2 * time.Millisecond)
	}
}

func sequence(session string, from, to int) []dashtest.ReceivedHeartbeat {
	var want []dashtest.ReceivedHeartbeat
	for seq := from; seq <= to; seq++ {
		want = append(want, dashtest.ReceivedHeartbeat{SessionID: session, Seq: seq})
	}
	return want
}

func TestForwarderSendsEachHeartbeatOnceInOrder(t *testing.T) {
	r := newRig(t)
	r.appendLines(t, "s1", 0, 249)
	stop := r.start(t, r.forwarder())

	r.waitForHeartbeats(t, 250)
	r.appendLines(t, "s1", 250, 254)
	r.waitForHeartbeats(t, 255)
	stop()

	if diff := cmp.Diff(sequence("s1", 0, 254), r.server.Heartbeats()); diff != "" {
		t.Errorf("heartbeats received differ (-want +got):\n%s", diff)
	}
	if got := r.server.Deliveries(); got != 255 {
		t.Errorf("Dash received %d heartbeats, want each of 255 once", got)
	}
}

func TestForwarderRecordsAcknowledgementsLikeTheHooksRelay(t *testing.T) {
	r := newRig(t)
	r.appendLines(t, "s1", 0, 4)
	stop := r.start(t, r.forwarder())
	r.waitForHeartbeats(t, 5)
	stop()

	info, err := os.Stat(filepath.Join(r.dir.Outbox(), "s1.jsonl"))
	if err != nil {
		t.Fatal(err)
	}
	raw, err := os.ReadFile(filepath.Join(r.dir.Cursors(), "s1.json"))
	if err != nil {
		t.Fatalf("no cursor was recorded: %v", err)
	}
	var cursor struct {
		Inode    float64 `json:"inode"`
		Offset   int64   `json:"offset"`
		AckedSeq int64   `json:"ackedSeq"`
	}
	if err := json.Unmarshal(raw, &cursor); err != nil {
		t.Fatalf("cursor %s is not the relay's format: %v", raw, err)
	}
	if cursor.Offset != info.Size() || cursor.AckedSeq != 4 || cursor.Inode == 0 {
		t.Errorf("cursor = %s, want offset %d, ackedSeq 4 and the outbox's inode", raw, info.Size())
	}
}

func TestForwarderResumesFromTheCursorAfterARestart(t *testing.T) {
	r := newRig(t)
	r.appendLines(t, "s1", 0, 9)
	stop := r.start(t, r.forwarder())
	r.waitForHeartbeats(t, 10)
	stop()

	r.appendLines(t, "s1", 10, 14)
	stop = r.start(t, r.forwarder())
	r.waitForHeartbeats(t, 15)
	stop()

	if got := r.server.Deliveries(); got != 15 {
		t.Errorf("Dash received %d heartbeats across a restart, want each of 15 once", got)
	}
}

func TestForwarderLosesNothingInALongOutage(t *testing.T) {
	r := newRig(t)
	r.server.SetOutage(true)
	r.appendLines(t, "s1", 0, 149)
	r.appendLines(t, "s2", 0, 49)
	stop := r.start(t, r.forwarder())

	time.Sleep(150 * time.Millisecond)
	r.appendLines(t, "s1", 150, 349)
	time.Sleep(150 * time.Millisecond)

	if got := r.server.Deliveries(); got != 0 {
		t.Fatalf("Dash received %d heartbeats during the outage, want 0", got)
	}
	if _, err := os.Stat(filepath.Join(r.dir.Cursors(), "s1.json")); err == nil {
		t.Error("a cursor was recorded during the outage, want heartbeats kept unacknowledged")
	}

	r.server.SetOutage(false)
	r.waitForHeartbeats(t, 400)
	stop()

	got := map[string][]int{}
	for _, received := range r.server.Heartbeats() {
		got[received.SessionID] = append(got[received.SessionID], received.Seq)
	}
	for session, last := range map[string]int{"s1": 349, "s2": 49} {
		var want []int
		for seq := 0; seq <= last; seq++ {
			want = append(want, seq)
		}
		if diff := cmp.Diff(want, got[session]); diff != "" {
			t.Errorf("session %s arrived out of order or incomplete (-want +got):\n%s", session, diff)
		}
	}
}

func TestForwarderKeepsHeartbeatsWhileDashRejectsTheKey(t *testing.T) {
	r := newRig(t)
	r.appendLines(t, "s1", 0, 2)
	rejecting := r.forwarder()
	rejecting.Send = func(ctx context.Context, batch []json.RawMessage) ([]dash.HeartbeatResult, error) {
		return r.client.SendHeartbeats(ctx, "seth-laptop", "wrong-key", batch)
	}
	stop := r.start(t, rejecting)

	time.Sleep(100 * time.Millisecond)
	stop()

	if got := r.server.Deliveries(); got != 0 {
		t.Errorf("Dash received %d heartbeats with a rejected key, want 0", got)
	}
	if _, err := os.Stat(filepath.Join(r.dir.Cursors(), "s1.json")); err == nil {
		t.Error("a cursor was recorded for heartbeats Dash refused, want them kept")
	}
}

func TestForwarderPassesOverLinesThatAreNotJSONAndSaysSo(t *testing.T) {
	r := newRig(t)
	r.appendLines(t, "s1", 0, 1)
	file, err := os.OpenFile(filepath.Join(r.dir.Outbox(), "s1.jsonl"), os.O_APPEND|os.O_WRONLY, 0o644)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := file.WriteString("not json\n"); err != nil {
		t.Fatal(err)
	}
	_ = file.Close()
	r.appendLines(t, "s1", 2, 3)
	stop := r.start(t, r.forwarder())

	r.waitForHeartbeats(t, 4)
	stop()

	log, err := os.ReadFile(r.dir.RelayLog())
	if err != nil || !strings.Contains(string(log), "is not JSON") {
		t.Errorf("relay.log = %q, %v, want it to name the line that was passed over", log, err)
	}
}

func TestForwarderLeavesALineStillBeingWritten(t *testing.T) {
	r := newRig(t)
	r.appendLines(t, "s1", 0, 0)
	file, err := os.OpenFile(filepath.Join(r.dir.Outbox(), "s1.jsonl"), os.O_APPEND|os.O_WRONLY, 0o644)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = file.Close() })
	if _, err := file.WriteString(`{"payload":{"sessionId":"s1","seq":1`); err != nil {
		t.Fatal(err)
	}
	stop := r.start(t, r.forwarder())
	r.waitForHeartbeats(t, 1)

	time.Sleep(50 * time.Millisecond)
	if got := r.server.Deliveries(); got != 1 {
		t.Fatalf("Dash received %d heartbeats, want the unfinished line left alone", got)
	}
	if _, err := file.WriteString(`,"harness":"claude-code","status":"working"}}` + "\n"); err != nil {
		t.Fatal(err)
	}
	r.waitForHeartbeats(t, 2)
	stop()
}

func TestForwarderRemovesAnEndedSessionOnceDelivered(t *testing.T) {
	r := newRig(t)
	r.appendLines(t, "s1", 0, 2)
	r.appendLines(t, "s2", 0, 2)
	if err := os.MkdirAll(r.dir.Sessions(), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(r.dir.Sessions(), "s1.json"), []byte(`{"seq":3,"ended":true}`), 0o644); err != nil {
		t.Fatal(err)
	}
	stop := r.start(t, r.forwarder())

	r.waitForHeartbeats(t, 6)
	waitFor(t, "the ended session's outbox to be removed", func() bool {
		_, err := os.Stat(filepath.Join(r.dir.Outbox(), "s1.jsonl"))
		return err != nil
	})
	stop()

	if _, err := os.Stat(filepath.Join(r.dir.Cursors(), "s1.json")); err == nil {
		t.Error("the ended session's cursor was kept, want it removed with its outbox")
	}
	if _, err := os.Stat(filepath.Join(r.dir.Outbox(), "s2.jsonl")); err != nil {
		t.Errorf("a session that has not ended lost its outbox: %v", err)
	}
}
