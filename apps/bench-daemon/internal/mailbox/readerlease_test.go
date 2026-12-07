package mailbox_test

import (
	"context"
	"encoding/json"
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

func TestReaderLeaseIsFreshWhileTheClaimIsHeldAndGoneWhenItIsGivenUp(t *testing.T) {
	r := newRig(t)
	holding := &mailbox.Holding{}
	lease := &mailbox.ReaderLease{Root: r.root, Holding: holding, Renew: 2 * time.Millisecond}
	forwarder := r.forwarder()
	forwarder.Holding = holding
	forwarder.Lease = lease

	ctx, cancel := context.WithCancel(t.Context())
	done := make(chan struct{})
	go func() {
		defer close(done)
		lease.Run(ctx)
	}()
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
	cancel()
	<-done
	if fileExists(leaseFile(t, r.root)) {
		t.Error("the lease came back after the renewer stopped")
	}
}

func TestReaderLeaseIsNotKeptWhileAnotherProcessHoldsTheClaim(t *testing.T) {
	r := newRig(t)
	other := startSleeper(t)
	if err := os.WriteFile(r.claim.PIDPath, []byte(strconv.Itoa(other.Process.Pid)), 0o600); err != nil {
		t.Fatal(err)
	}
	holding := &mailbox.Holding{}
	lease := &mailbox.ReaderLease{Root: r.root, Holding: holding, Renew: 2 * time.Millisecond}
	forwarder := r.forwarder()
	forwarder.Holding = holding
	forwarder.Lease = lease
	r.start(t, forwarder)

	ctx, cancel := context.WithCancel(t.Context())
	done := make(chan struct{})
	go func() {
		defer close(done)
		lease.Run(ctx)
	}()
	time.Sleep(50 * time.Millisecond)
	cancel()
	<-done

	if fileExists(leaseFile(t, r.root)) {
		t.Error("a lease was kept by a process that does not hold the claim")
	}
}

func TestReaderLeaseExpiresAfterItsTTLWhenTheDaemonIsKilled(t *testing.T) {
	root := t.TempDir()
	now := time.Date(2026, 12, 7, 10, 0, 0, 0, time.UTC)
	holding := &mailbox.Holding{}
	holding.Set(true)
	lease := &mailbox.ReaderLease{Root: root, Holding: holding, Renew: time.Hour, Now: func() time.Time { return now }}

	ctx, cancel := context.WithCancel(t.Context())
	done := make(chan struct{})
	go func() {
		defer close(done)
		lease.Run(ctx)
	}()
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
	if len(entries) != 1 || !fileExists(other) {
		t.Errorf("readers.d holds %d entries and the lease exists is %v, want the lease alone and untouched", len(entries), fileExists(other))
	}
}
