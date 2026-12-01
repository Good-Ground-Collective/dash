package command_test

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dashtest"
)

type servedBench struct {
	bench
	server *dashtest.Server
	stop   func()
}

func serveBench(t *testing.T, options dashtest.Options) servedBench {
	t.Helper()

	server := newServer(t, options)
	b := newBench(t, server)
	if err := b.daemon.Pair(t.Context(), server.URL); err != nil {
		t.Fatalf("Pair() failed: %v", err)
	}
	return servedBench{bench: b, server: server}
}

func (s *servedBench) start(t *testing.T) {
	t.Helper()

	ctx, cancel := context.WithCancel(t.Context())
	served := make(chan error, 1)
	go func() { served <- s.daemon.Serve(ctx) }()

	stopped := false
	s.stop = func() {
		if stopped {
			return
		}
		stopped = true
		cancel()
		if err := <-served; err != nil {
			t.Errorf("Serve() after stop = %v, want nil", err)
		}
	}
	t.Cleanup(s.stop)
}

func (s *servedBench) appendHeartbeats(t *testing.T, session string, from, to int) {
	t.Helper()
	if err := os.MkdirAll(s.state.Outbox(), 0o755); err != nil {
		t.Fatal(err)
	}

	var lines strings.Builder
	for seq := from; seq <= to; seq++ {
		fmt.Fprintf(&lines, `{"schemaVersion":"1.0","kind":"agent.heartbeat","id":"%s-%d","emittedAt":"2026-11-30T10:00:00Z","payload":{"sessionId":%q,"seq":%d,"harness":"claude-code","status":"working"}}`+"\n", session, seq, session, seq)
	}
	file, err := os.OpenFile(filepath.Join(s.state.Outbox(), session+".jsonl"), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = file.Close() }()
	if _, err := file.WriteString(lines.String()); err != nil {
		t.Fatal(err)
	}
}

func (s *servedBench) waitForHeartbeats(t *testing.T, count int) {
	t.Helper()
	deadline := time.Now().Add(20 * time.Second)
	for len(s.server.Heartbeats()) < count {
		if time.Now().After(deadline) {
			t.Fatalf("timed out with %d of %d heartbeats stored", len(s.server.Heartbeats()), count)
		}
		time.Sleep(5 * time.Millisecond)
	}
}

// waitForAcknowledged waits until the session's cursor file says every line of
// its outbox is acknowledged, up to ackedSeq, so a bench stopped afterwards has
// recorded what Dash took.
func (s *servedBench) waitForAcknowledged(t *testing.T, session string, ackedSeq int64) {
	t.Helper()
	deadline := time.Now().Add(20 * time.Second)
	for !s.acknowledged(session, ackedSeq) {
		if time.Now().After(deadline) {
			t.Fatalf("timed out waiting for session %s to be acknowledged up to seq %d", session, ackedSeq)
		}
		time.Sleep(5 * time.Millisecond)
	}
}

func (s *servedBench) acknowledged(session string, ackedSeq int64) bool {
	info, err := os.Stat(filepath.Join(s.state.Outbox(), session+".jsonl"))
	if err != nil {
		return false
	}
	raw, err := os.ReadFile(filepath.Join(s.state.Cursors(), session+".json"))
	if err != nil {
		return false
	}
	var cursor struct {
		Offset   int64  `json:"offset"`
		AckedSeq *int64 `json:"ackedSeq"`
	}
	return json.Unmarshal(raw, &cursor) == nil && cursor.Offset == info.Size() && cursor.AckedSeq != nil && *cursor.AckedSeq == ackedSeq
}

func sequence(session string, from, to int) []dashtest.ReceivedHeartbeat {
	var want []dashtest.ReceivedHeartbeat
	for seq := from; seq <= to; seq++ {
		want = append(want, dashtest.ReceivedHeartbeat{SessionID: session, Seq: seq})
	}
	return want
}

func TestServeForwardsEachHeartbeatOnceAndHoldsTheRelayClaim(t *testing.T) {
	s := serveBench(t, dashtest.Options{})
	s.appendHeartbeats(t, "s1", 0, 29)
	s.start(t)

	s.waitForHeartbeats(t, 30)
	s.appendHeartbeats(t, "s1", 30, 34)
	s.waitForHeartbeats(t, 35)
	s.waitForAcknowledged(t, "s1", 34)

	pid, err := os.ReadFile(s.state.RelayPID())
	if err != nil || string(pid) != strconv.Itoa(os.Getpid()) {
		t.Errorf("relay.pid = %q, %v, want the daemon's process ID %d so hooks start no relay", pid, err, os.Getpid())
	}

	s.stop()
	if diff := cmp.Diff(sequence("s1", 0, 34), s.server.Heartbeats()); diff != "" {
		t.Errorf("heartbeats differ (-want +got):\n%s", diff)
	}
	if got := s.server.Deliveries(); got != 35 {
		t.Errorf("Dash received %d heartbeats, want each of 35 once", got)
	}
	if _, err := os.Stat(s.state.RelayPID()); err == nil {
		t.Error("relay.pid still exists after the daemon stopped, want the hooks' relay free to start again")
	}
}

func TestServeReportsUnderTheNameInTheHooksConfigWithTheBenchKey(t *testing.T) {
	s := serveBench(t, dashtest.Options{})
	config := `{"apiUrl":"https://elsewhere.example.com","apiKey":"dash_live_OTHER","reporterName":"seth-laptop"}`
	if err := os.WriteFile(s.daemon.HooksConfigPath, []byte(config), 0o600); err != nil {
		t.Fatal(err)
	}
	s.appendHeartbeats(t, "s1", 0, 2)
	s.start(t)

	s.waitForHeartbeats(t, 3)
	s.stop()

	if diff := cmp.Diff([]string{"seth-laptop"}, s.server.Reporters()); diff != "" {
		t.Errorf("reporter names differ (-want +got):\n%s", diff)
	}
}

func TestServeReportsAsTheBenchWhenTheHooksNameNoReporter(t *testing.T) {
	s := serveBench(t, dashtest.Options{})
	s.appendHeartbeats(t, "s1", 0, 2)
	s.start(t)

	s.waitForHeartbeats(t, 3)
	s.stop()

	if diff := cmp.Diff([]string{"bench-7"}, s.server.Reporters()); diff != "" {
		t.Errorf("reporter names differ (-want +got):\n%s", diff)
	}
}

func TestServeWaitsForARunningRelayBeforeSending(t *testing.T) {
	s := serveBench(t, dashtest.Options{})
	relay := exec.CommandContext(t.Context(), "sleep", "60")
	if err := relay.Start(); err != nil {
		t.Fatalf("start a stand-in relay: %v", err)
	}
	t.Cleanup(func() { _ = relay.Process.Kill(); _ = relay.Wait() })
	if err := os.MkdirAll(s.state.Root, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(s.state.RelayPID(), []byte(strconv.Itoa(relay.Process.Pid)), 0o644); err != nil {
		t.Fatal(err)
	}
	s.appendHeartbeats(t, "s1", 0, 4)
	s.start(t)

	time.Sleep(300 * time.Millisecond)
	if got := s.server.Deliveries(); got != 0 {
		t.Fatalf("Dash received %d heartbeats while a relay held the claim, want 0 so the two never send at once", got)
	}

	if err := relay.Process.Kill(); err != nil {
		t.Fatal(err)
	}
	_ = relay.Wait()
	s.waitForHeartbeats(t, 5)
	s.waitForAcknowledged(t, "s1", 4)
	s.stop()

	if got := s.server.Deliveries(); got != 5 {
		t.Errorf("Dash received %d heartbeats, want each of 5 once", got)
	}
}

func TestServeDeliversEverythingInOrderAfterAnOutage(t *testing.T) {
	s := serveBench(t, dashtest.Options{})
	s.server.SetOutage(true)
	s.appendHeartbeats(t, "s1", 0, 149)
	s.appendHeartbeats(t, "s2", 0, 49)
	s.start(t)

	time.Sleep(300 * time.Millisecond)
	s.appendHeartbeats(t, "s1", 150, 199)
	time.Sleep(300 * time.Millisecond)
	if got := s.server.Deliveries(); got != 0 {
		t.Fatalf("Dash received %d heartbeats during the outage, want 0", got)
	}

	s.server.SetOutage(false)
	s.waitForHeartbeats(t, 250)
	s.waitForAcknowledged(t, "s1", 199)
	s.waitForAcknowledged(t, "s2", 49)
	s.stop()

	received := map[string][]int{}
	for _, heartbeat := range s.server.Heartbeats() {
		received[heartbeat.SessionID] = append(received[heartbeat.SessionID], heartbeat.Seq)
	}
	for session, last := range map[string]int{"s1": 199, "s2": 49} {
		want := make([]int, last+1)
		for seq := range want {
			want[seq] = seq
		}
		if diff := cmp.Diff(want, received[session]); diff != "" {
			t.Errorf("session %s arrived out of order or incomplete (-want +got):\n%s", session, diff)
		}
	}
	if !strings.Contains(s.out.String(), "keeping them and retrying") {
		t.Errorf("output = %q, want it to say heartbeats are being kept while Dash is unreachable", s.out.String())
	}
}
