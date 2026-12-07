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

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/atomicfile"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const (
	// ReaderName is the name the bench daemon's lease file is kept under.
	ReaderName = "bench-daemon"

	defaultLeaseRenew = 10 * time.Second
	defaultLeaseTTL   = time.Minute
	leaseTimeFormat   = "2006-01-02T15:04:05.000Z"
)

// ReaderLease tells the writers of mailbox envelopes that something reads the
// mailbox: while Holding is set, Run keeps a lease file in the mailbox root
// fresh, and Remove deletes it. A lease the daemon never gets to remove, as
// after a kill, stops counting once its TTL has passed.
//
// A nil *ReaderLease does nothing.
type ReaderLease struct {
	// Root is the mailbox root the lease file is kept under.
	Root string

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

	mu      sync.Mutex
	written bool
	failing bool
}

// Run renews the lease while Holding is set, removes it when the claim is lost,
// and removes it before returning once ctx ends, which is not an error.
func (l *ReaderLease) Run(ctx context.Context) {
	if l == nil {
		return
	}
	for {
		l.renewIfHeld()
		if !sleepUnlessWoken(ctx, orDefault(l.Renew, defaultLeaseRenew), []<-chan struct{}{l.Holding.Wake()}) {
			l.Remove()
			return
		}
	}
}

// Remove deletes the lease, and stops a renewal in flight from writing it again.
func (l *ReaderLease) Remove() {
	if l == nil {
		return
	}
	l.mu.Lock()
	defer l.mu.Unlock()

	l.written = false
	l.keepGoing(l.remove())
}

func (l *ReaderLease) renewIfHeld() {
	l.mu.Lock()
	defer l.mu.Unlock()

	if !l.Holding.Held() {
		if l.written {
			l.written = false
			l.keepGoing(l.remove())
		}
		return
	}
	l.keepGoing(l.write())
}

func (l *ReaderLease) write() error {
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
	if err := os.MkdirAll(standards.ReadersDirectory(l.Root), 0o700); err != nil {
		return fmt.Errorf("create reader lease folder: %w", err)
	}
	if err := atomicfile.Write(file, content, 0o600); err != nil {
		return err
	}
	l.written = true
	return nil
}

func (l *ReaderLease) remove() error {
	file, err := standards.ReaderFile(l.Root, ReaderName)
	if err != nil {
		return err
	}
	if err := os.Remove(file); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return fmt.Errorf("remove reader lease: %w", err)
	}
	return nil
}

func (l *ReaderLease) keepGoing(err error) {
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

func (l *ReaderLease) now() time.Time {
	if l.Now == nil {
		return time.Now()
	}
	return l.Now()
}
