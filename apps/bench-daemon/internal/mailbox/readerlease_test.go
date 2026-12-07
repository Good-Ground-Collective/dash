package mailbox_test

import (
	"context"
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/mailbox"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

func leaseFile(t *testing.T, root string) string {
	t.Helper()

	file, err := standards.ReaderFile(root, mailbox.ReaderName)
	if err != nil {
		t.Fatal(err)
	}
	return file
}

func readLease(t *testing.T, root string) standards.ReaderLease {
	t.Helper()

	data, err := os.ReadFile(leaseFile(t, root))
	if err != nil {
		t.Fatal(err)
	}
	var lease standards.ReaderLease
	if err := json.Unmarshal(data, &lease); err != nil {
		t.Fatalf("lease %s is not JSON: %v", data, err)
	}
	return lease
}

// neverExists fails the test if the file appears within d, checking well inside every renew period the tests use.
func neverExists(t *testing.T, what, file string, d time.Duration) {
	t.Helper()

	deadline := time.Now().Add(d)
	for time.Now().Before(deadline) {
		if fileExists(file) {
			t.Fatalf("%s: %s exists, want it absent", what, file)
		}
		time.Sleep(time.Millisecond)
	}
}

func startKeeper(ctx context.Context, keeper *mailbox.ReaderLeaseKeeper) (done <-chan struct{}) {
	finished := make(chan struct{})
	go func() {
		defer close(finished)
		keeper.Run(ctx)
	}()
	return finished
}

func TestReaderLeaseIsFreshWhileTheClaimIsHeldAndGoneWhenItIsGivenUp(t *testing.T) {
	r := newRig(t)
	holding := &mailbox.Holding{}
	lease := &mailbox.ReaderLeaseKeeper{Root: r.root, Holding: holding, Renew: 2 * time.Millisecond}
	forwarder := r.forwarder()
	forwarder.Holding = holding
	forwarder.Lease = lease

	ctx, cancel := context.WithCancel(t.Context())
	done := startKeeper(ctx, lease)
	stop := r.start(t, forwarder)

	waitFor(t, "the lease to be written", func() bool { return fileExists(leaseFile(t, r.root)) })
	first := readLease(t, r.root)
	waitFor(t, "the lease to be renewed", func() bool { return readLease(t, r.root).RenewedAt != first.RenewedAt })

	got := readLease(t, r.root)
	expires, err := time.Parse(time.RFC3339Nano, got.ExpiresAt)
	if err != nil {
		t.Fatalf("expiresAt %q is not a timestamp: %v", got.ExpiresAt, err)
	}
	if got.Reader != mailbox.ReaderName || got.PID != os.Getpid() || !expires.After(time.Now()) {
		t.Errorf("lease = %+v, want reader %q, pid %d and an expiry in the future", got, mailbox.ReaderName, os.Getpid())
	}

	stop()
	if fileExists(leaseFile(t, r.root)) {
		t.Error("the lease is still there after the forwarder gave up the claim")
	}
	neverExists(t, "the lease came back while the keeper kept running", leaseFile(t, r.root), 30*time.Millisecond)
	cancel()
	<-done
}

func TestReaderLeaseIsNotKeptWhileAnotherProcessHoldsTheClaim(t *testing.T) {
	r := newRig(t)
	other := startSleeper(t)
	if err := os.WriteFile(r.claim.PIDPath, []byte(strconv.Itoa(other.Process.Pid)), 0o600); err != nil {
		t.Fatal(err)
	}
	holding := &mailbox.Holding{}
	lease := &mailbox.ReaderLeaseKeeper{Root: r.root, Holding: holding, Renew: 2 * time.Millisecond}
	forwarder := r.forwarder()
	forwarder.Holding = holding
	forwarder.Lease = lease
	r.start(t, forwarder)

	ctx, cancel := context.WithCancel(t.Context())
	done := startKeeper(ctx, lease)

	neverExists(t, "a lease was kept by a process that does not hold the claim", leaseFile(t, r.root), 50*time.Millisecond)
	cancel()
	<-done
}

func TestReaderLeaseKeeperThatNeverHeldTheClaimLeavesAnotherLeaseInPlace(t *testing.T) {
	r := newRig(t)
	file := leaseFile(t, r.root)
	if err := os.MkdirAll(filepath.Dir(file), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(file, []byte(`{"reader":"bench-daemon"}`), 0o600); err != nil {
		t.Fatal(err)
	}
	keeper := &mailbox.ReaderLeaseKeeper{Root: r.root, Holding: &mailbox.Holding{}, Renew: 2 * time.Millisecond}

	ctx, cancel := context.WithCancel(t.Context())
	done := startKeeper(ctx, keeper)
	time.Sleep(20 * time.Millisecond)
	cancel()
	<-done
	keeper.Remove()

	if !fileExists(file) {
		t.Error("a keeper that never wrote the lease removed another process's lease")
	}
}

func TestReaderLeaseIsRemovedWhileDashRefusesTheKeyAndWrittenAgainOnceItIsAccepted(t *testing.T) {
	r := newRig(t)
	r.useKey("dash_bench_REVOKED")
	question := r.writeQuestion(t, "s1", "q-1")
	holding := &mailbox.Holding{}
	keeper := &mailbox.ReaderLeaseKeeper{Root: r.root, Holding: holding, Renew: 2 * time.Millisecond}
	forwarder := r.forwarder()
	forwarder.Holding = holding
	forwarder.Lease = keeper
	ctx, cancel := context.WithCancel(t.Context())
	done := startKeeper(ctx, keeper)
	stop := r.start(t, forwarder)

	waitFor(t, "the first refusal", func() bool { return r.server.MailboxKeyRefusals() >= 1 })
	time.Sleep(50 * time.Millisecond)
	neverExists(t, "the lease was kept while Dash refuses the key", leaseFile(t, r.root), 100*time.Millisecond)

	r.useKey(apiKey)
	waitFor(t, "the envelope to be sent once the key is accepted", func() bool { return !fileExists(question) })
	waitFor(t, "the lease to be written again", func() bool { return fileExists(leaseFile(t, r.root)) })

	r.useKey("dash_bench_REVOKED")
	r.writeQuestion(t, "s1", "q-2")
	refusals := r.server.MailboxKeyRefusals()
	waitFor(t, "the key to be refused again", func() bool { return r.server.MailboxKeyRefusals() > refusals })
	stop()
	neverExists(t, "the lease came back after the claim was given up", leaseFile(t, r.root), 30*time.Millisecond)
	cancel()
	<-done
}

func TestReaderLeaseIsWrittenWithASixtySecondExpiry(t *testing.T) {
	root := t.TempDir()
	now := time.Date(2026, 12, 7, 10, 0, 0, 0, time.UTC)
	holding := &mailbox.Holding{}
	holding.Set(true)
	lease := &mailbox.ReaderLeaseKeeper{Root: root, Holding: holding, Renew: time.Hour, Now: func() time.Time { return now }}

	ctx, cancel := context.WithCancel(t.Context())
	done := startKeeper(ctx, lease)
	waitFor(t, "the lease to be written", func() bool { return fileExists(leaseFile(t, root)) })

	want := standards.ReaderLease{
		Reader:    "bench-daemon",
		PID:       os.Getpid(),
		RenewedAt: "2026-12-07T10:00:00.000Z",
		ExpiresAt: "2026-12-07T10:01:00.000Z",
	}
	if diff := cmp.Diff(want, readLease(t, root)); diff != "" {
		t.Errorf("lease (-want +got):\n%s", diff)
	}
	cancel()
	<-done
}

func TestReaderLeaseFolderIsNotASession(t *testing.T) {
	r := newRig(t)
	readers := standards.ReadersDirectory(r.root)
	if err := os.MkdirAll(readers, 0o700); err != nil {
		t.Fatal(err)
	}
	other := filepath.Join(readers, "hooks-relay.json")
	if err := os.WriteFile(other, []byte(`{"reader":"hooks-relay"}`), 0o600); err != nil {
		t.Fatal(err)
	}
	file := r.writeQuestion(t, "s1", "a-1")
	r.start(t, r.forwarder())

	waitFor(t, "the envelope to be sent", func() bool { return !fileExists(file) })

	entries, err := os.ReadDir(readers)
	if err != nil {
		t.Fatal(err)
	}
	var names []string
	for _, entry := range entries {
		names = append(names, entry.Name())
	}
	if diff := cmp.Diff([]string{"hooks-relay.json"}, names); diff != "" {
		t.Errorf("readers.d entries (-want +got):\n%s", diff)
	}
	content, err := os.ReadFile(other)
	if err != nil {
		t.Fatal(err)
	}
	if got, want := string(content), `{"reader":"hooks-relay"}`; got != want {
		t.Errorf("hooks-relay.json = %q, want %q", got, want)
	}
}

func TestReaderLeaseIsRemovedWhenPollingRejectsTheKeyEvenThoughEmptyForwardingPassesSucceed(t *testing.T) {
	p := newPollerRig(t)
	p.server.RefuseAnswerRoutes(http.StatusForbidden)
	holding := &mailbox.Holding{}
	keeper := &mailbox.ReaderLeaseKeeper{Root: p.root, Holding: holding, Renew: 2 * time.Millisecond}
	p.poller.Holding = holding
	p.poller.Lease = keeper
	forwarder := p.forwarder()
	forwarder.Holding = holding
	forwarder.Lease = keeper
	ctx, cancel := context.WithCancel(t.Context())
	done := startKeeper(ctx, keeper)
	stopPoller := p.run(t)
	stopForwarder := p.start(t, forwarder)

	waitFor(t, "the poller to be refused", func() bool { return p.server.AnswerFetches() >= 1 })
	waitFor(t, "the lease to be removed", func() bool { return !fileExists(leaseFile(t, p.root)) })
	neverExists(t, "the lease came back while polling is refused", leaseFile(t, p.root), 100*time.Millisecond)

	p.server.RefuseAnswerRoutes(0)
	waitFor(t, "the lease to be written once polling works", func() bool { return fileExists(leaseFile(t, p.root)) })
	stopForwarder()
	stopPoller()
	cancel()
	<-done
}
