package mailbox

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"sync"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/files"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const (
	// ReaderName is the name the bench daemon's lease file is kept under.
	ReaderName = "bench-daemon"

	leaseSourceForwarder = "forwarder"

	defaultLeaseRenew = 10 * time.Second
	defaultLeaseTTL   = time.Minute
	leaseTimeFormat   = "2006-01-02T15:04:05.000Z"
)

// ReaderLeaseKeeper tells the writers of mailbox envelopes that something reads
// the mailbox: while Holding is set and Dash accepts the bench key, Run keeps a
// lease file in the mailbox root fresh, and Remove deletes the file this keeper
// wrote. A lease the daemon never gets to remove, as after a kill, stops
// counting once its TTL has passed.
//
// A nil *ReaderLeaseKeeper does nothing.
type ReaderLeaseKeeper struct {
	// Root is the mailbox root the lease file is kept under.
	Root string

	// Files reads and writes what is under Root. Nil means files.Host.
	Files files.FS

	// Bench, when set, is the keeper of the bench-wide root: this keeper's
	// lease is not kept while that one is refused.
	Bench *ReaderLeaseKeeper

	// Holding is the single-sender claim; the lease is kept only while it is held.
	Holding *Holding

	// Renew is how often the lease is rewritten. Default 10 seconds.
	Renew time.Duration

	// TTL is how far ahead each renewal sets the lease's expiry. Default 60 seconds.
	TTL time.Duration

	// Out receives a line when keeping the lease starts failing and when it
	// recovers, once per run of failures. Nil discards them.
	Out io.Writer

	// Now is the current time. A nil Now means time.Now.
	Now func() time.Time

	mu        sync.Mutex
	written   bool
	rejecting map[string]struct{}
	failing   bool
}

// Run renews the lease on its own tick while Holding is set and the lease is
// not refused by Dash, removes it when either stops holding, and removes it before
// returning once ctx ends, which is not an error. It does not wait on
// Holding.Wake: that wake is single-slot and belongs to the pollers, so the
// lease is first written at most one Renew after the claim is taken.
func (l *ReaderLeaseKeeper) Run(ctx context.Context) {
	if l == nil {
		return
	}
	for {
		l.renewIfHeld()
		if !sleepUnlessWoken(ctx, orDefault(l.Renew, defaultLeaseRenew), nil) {
			l.Remove()
			return
		}
	}
}

// Rejected records whether Dash refused the bench key to source, the component
// that last talked to Dash for it. The lease is not kept, and the file this
// keeper wrote is removed, while any source is refused; a source clears its own
// refusal only once Dash has accepted a request from it, so one that has
// nothing to ask does not clear another's.
func (l *ReaderLeaseKeeper) Rejected(source string, rejected bool) {
	if l == nil {
		return
	}
	l.mu.Lock()
	defer l.mu.Unlock()

	if !rejected {
		delete(l.rejecting, source)
		return
	}
	if l.rejecting == nil {
		l.rejecting = map[string]struct{}{}
	}
	l.rejecting[source] = struct{}{}
	l.removeIfWritten()
}

// Remove deletes the lease file if this keeper wrote it, so a keeper that never
// held the claim leaves another process's lease alone, and stops a renewal in
// flight from writing it again.
func (l *ReaderLeaseKeeper) Remove() {
	if l == nil {
		return
	}
	l.mu.Lock()
	defer l.mu.Unlock()

	l.removeIfWritten()
}

func (l *ReaderLeaseKeeper) renewIfHeld() {
	l.mu.Lock()
	defer l.mu.Unlock()

	if !l.Holding.Held() || len(l.rejecting) > 0 || l.Bench.refused() {
		l.removeIfWritten()
		return
	}
	l.keepGoing(l.write())
}

func (l *ReaderLeaseKeeper) refused() bool {
	if l == nil {
		return false
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	return len(l.rejecting) > 0
}

func (l *ReaderLeaseKeeper) removeIfWritten() {
	if !l.written {
		return
	}
	l.written = false
	l.keepGoing(l.remove())
}

func (l *ReaderLeaseKeeper) write() error {
	file, err := standards.ReaderFile(l.Root, ReaderName)
	if err != nil {
		return err
	}
	now := l.now()
	content, err := json.Marshal(standards.ReaderLease{
		Reader:    ReaderName,
		PID:       os.Getpid(),
		RenewedAt: now.UTC().Format(leaseTimeFormat),
		ExpiresAt: now.Add(orDefault(l.TTL, defaultLeaseTTL)).UTC().Format(leaseTimeFormat),
	})
	if err != nil {
		return fmt.Errorf("encode reader lease: %w", err)
	}
	if err := files.Or(l.Files).MkdirAll(standards.ReadersDirectory(l.Root), 0o700); err != nil {
		return fmt.Errorf("create reader lease folder: %w", err)
	}
	if err := files.Or(l.Files).Write(file, content, 0o600); err != nil {
		return err
	}
	l.written = true
	return nil
}

func (l *ReaderLeaseKeeper) remove() error {
	file, err := standards.ReaderFile(l.Root, ReaderName)
	if err != nil {
		return err
	}
	if err := files.Or(l.Files).Remove(file); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return fmt.Errorf("remove reader lease: %w", err)
	}
	return nil
}

func (l *ReaderLeaseKeeper) keepGoing(err error) {
	if err == nil {
		if l.failing && l.Out != nil {
			_, _ = fmt.Fprintln(l.Out, "keeping the mailbox reader lease works again")
		}
		l.failing = false
		return
	}
	if !l.failing && l.Out != nil {
		_, _ = fmt.Fprintf(l.Out, "could not keep the mailbox reader lease, will try again: %v\n", err)
	}
	l.failing = true
}

func (l *ReaderLeaseKeeper) now() time.Time {
	if l.Now == nil {
		return time.Now()
	}
	return l.Now()
}
