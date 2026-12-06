package mailbox_test

import (
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
)

const firstStop = "0198f3c2-7d5e-7a41-9b0c-3f2a6d1e8d01"

func stopFor(id, session string) string {
	return fmt.Sprintf(
		`{"schemaVersion":"1.0","kind":"agent.stop","id":%q,"emittedAt":"2026-12-05T10:00:00.000Z","payload":{"sessionId":%q,"reason":"Wrong branch"}}`,
		id, session,
	)
}

func (p *pollerRig) stopFile(session, id string) string {
	return filepath.Join(p.root, session, "inbox", id+".stop.json")
}

func stopsAcknowledged(p *pollerRig) func() bool {
	return func() bool { return len(p.server.AcknowledgedStops()) > 0 }
}

func TestPollerWritesAStopIntoTheInboxAndAcknowledgesIt(t *testing.T) {
	p := newPollerRig(t)
	p.session(t, "s1")
	p.server.QueueStop(stopFor(firstStop, "s1"))
	stop := p.run(t)

	waitFor(t, "the stop acknowledgement", stopsAcknowledged(p))
	stop()

	file := p.stopFile("s1", firstStop)
	raw, err := os.ReadFile(file)
	if err != nil {
		t.Fatalf("stop file missing: %v", err)
	}
	for _, want := range []string{`"kind":"agent.stop"`, `"id":"` + firstStop + `"`, `"sessionId":"s1"`, `"reason":"Wrong branch"`} {
		if !strings.Contains(string(raw), want) {
			t.Errorf("stop file = %s, want it to hold %s", raw, want)
		}
	}
	info, err := os.Stat(file)
	if err != nil {
		t.Fatal(err)
	}
	if info.Mode().Perm() != 0o600 {
		t.Errorf("stop file mode = %v, want 0600", info.Mode().Perm())
	}
	entries, err := os.ReadDir(filepath.Dir(file))
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 1 {
		t.Errorf("inbox holds %d entries, want only the stop, no temporary file", len(entries))
	}
	if diff := cmp.Diff([][]string{{firstStop}}, p.server.AcknowledgedStops()); diff != "" {
		t.Errorf("stop acknowledgements (-want +got):\n%s", diff)
	}
}

func TestPollerNeitherWritesNorAcknowledgesAStopForAnUnknownSession(t *testing.T) {
	p := newPollerRig(t)
	p.session(t, "s1")
	p.server.QueueStop(stopFor(firstStop, "elsewhere"))
	stop := p.run(t)

	waitFor(t, "several looks at the stop", func() bool { return p.server.StopFetches() >= 4 })
	stop()

	if _, err := os.Stat(filepath.Join(p.root, "elsewhere")); err == nil {
		t.Error("a mailbox folder was created for a session this bench does not have")
	}
	if acks := p.server.AcknowledgedStops(); len(acks) != 0 {
		t.Errorf("acknowledged %v, want the stop left for the machine that owns the session", acks)
	}
}

func TestPollerLeavesAStopUnacknowledgedWhileItCannotBeWritten(t *testing.T) {
	p := newPollerRig(t)
	p.session(t, "s1")
	if err := os.WriteFile(filepath.Join(p.root, "s1", "inbox"), nil, 0o644); err != nil {
		t.Fatal(err)
	}
	p.server.QueueStop(stopFor(firstStop, "s1"))
	stop := p.run(t)

	waitFor(t, "the failed write to be logged", func() bool {
		return strings.Contains(p.log.text(), "could not write the stop request "+firstStop)
	})
	waitFor(t, "a second look at the stop", func() bool { return p.server.StopFetches() >= 3 })
	if acks := p.server.AcknowledgedStops(); len(acks) != 0 {
		t.Fatalf("acknowledged %v before the stop was written", acks)
	}

	if err := os.Remove(filepath.Join(p.root, "s1", "inbox")); err != nil {
		t.Fatal(err)
	}
	waitFor(t, "the acknowledgement once the inbox works", stopsAcknowledged(p))
	stop()

	if _, err := os.Stat(p.stopFile("s1", firstStop)); err != nil {
		t.Errorf("stop file after the retry: %v", err)
	}
}

func TestPollerOnlyAcknowledgesAStopWhoseFileIsAlreadyThere(t *testing.T) {
	p := newPollerRig(t)
	p.session(t, "s1")
	file := p.stopFile("s1", firstStop)
	if err := os.MkdirAll(filepath.Dir(file), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(file, []byte("already here"), 0o600); err != nil {
		t.Fatal(err)
	}
	p.server.QueueStop(stopFor(firstStop, "s1"))
	stop := p.run(t)

	waitFor(t, "the stop acknowledgement", stopsAcknowledged(p))
	stop()

	raw, err := os.ReadFile(file)
	if err != nil || string(raw) != "already here" {
		t.Errorf("stop file = %q, %v; want it left as it was", raw, err)
	}
}

func TestPollerRedeliversAStopUntilItIsAcknowledged(t *testing.T) {
	p := newPollerRig(t)
	p.session(t, "s1")
	p.server.QueueStop(stopFor(firstStop, "s1"))
	p.server.RefuseStopRoutes(http.StatusServiceUnavailable)
	stop := p.run(t)

	waitFor(t, "asking while Dash is down", func() bool { return p.server.StopFetches() >= 2 })
	if _, err := os.Stat(p.stopFile("s1", firstStop)); err == nil {
		t.Fatal("stop written while Dash was down")
	}
	p.server.RefuseStopRoutes(0)
	waitFor(t, "the stop acknowledgement", stopsAcknowledged(p))
	stop()
}

func TestPollerSlowsStopsToTheRejectedPaceWhenDashRefusesTheKey(t *testing.T) {
	p := newPollerRig(t)
	p.poller.Timing.RejectedPoll = time.Second
	p.session(t, "s1")
	p.server.QueueStop(stopFor(firstStop, "s1"))
	p.rig.useKey("dash_bench_REVOKED")
	stop := p.run(t)

	waitFor(t, "the refusal to be reported", func() bool {
		return strings.Contains(p.out.String(), "Dash rejected the bench key, asking for answers again later")
	})
	time.Sleep(100 * time.Millisecond)
	if got := p.server.StopFetches(); got != 1 {
		t.Fatalf("asked for stops %d times in 100ms after a refused key, want the slow re-ask", got)
	}

	p.rig.useKey(apiKey)
	stop()
}
