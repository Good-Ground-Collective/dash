package command_test

import (
	"bytes"
	"errors"
	"fmt"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dashtest"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/keychain"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sampling"
)

var errLocked = fmt.Errorf("read the bench key from the keychain: %w", keychain.ErrLocked)

type lockedBuffer struct {
	mu     sync.Mutex
	buffer bytes.Buffer
}

func (l *lockedBuffer) Write(p []byte) (int, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.buffer.Write(p)
}

func (l *lockedBuffer) String() string {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.buffer.String()
}

func TestServeWaitsForALockedKeychainAndStartsWhenItIsUnlocked(t *testing.T) {
	s := serveBench(t, dashtest.Options{})
	out := &lockedBuffer{}
	s.daemon.Out = out
	s.daemon.Timing = sampling.Timing{
		SampleInterval: 5 * time.Millisecond, ConfigPoll: 20 * time.Millisecond, InfoCheck: time.Minute,
		MinBackoff: time.Millisecond, MaxBackoff: 4 * time.Millisecond,
	}
	s.keys.failReads(errLocked)
	s.start(t)

	waitFor(t, "several reads of the locked keychain", func() bool { return s.keys.readCount() >= 5 })
	if got := strings.Count(out.String(), keychain.UnlockCommand); got != 1 {
		t.Errorf("unlock command logged %d times while locked, want once:\n%s", got, out.String())
	}
	if strings.Contains(out.String(), "Connected to") {
		t.Fatalf("Serve() connected while the keychain was locked:\n%s", out.String())
	}

	s.keys.failReads(nil)

	waitFor(t, "the connection once unlocked", func() bool { return strings.Contains(out.String(), "Connected to") })
	s.stop()
	if !strings.Contains(out.String(), "keychain is unlocked") {
		t.Errorf("output = %q, want it to say the keychain was unlocked", out.String())
	}
}

func TestServeStopsWaitingForALockedKeychainWhenToldTo(t *testing.T) {
	s := serveBench(t, dashtest.Options{})
	s.daemon.Out = &lockedBuffer{}
	s.daemon.Timing = sampling.Timing{MinBackoff: time.Millisecond, MaxBackoff: 4 * time.Millisecond}
	s.keys.failReads(errLocked)
	s.start(t)
	waitFor(t, "a read of the locked keychain", func() bool { return s.keys.readCount() >= 2 })

	s.stop()
}

func TestServeStillFailsOnOtherKeyErrors(t *testing.T) {
	s := serveBench(t, dashtest.Options{})
	broken := errors.New("keychain exploded")
	s.keys.failReads(broken)

	if err := s.daemon.Serve(t.Context()); !errors.Is(err, broken) {
		t.Errorf("Serve() error = %v, want %v", err, broken)
	}
}
