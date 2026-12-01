package command_test

import (
	"errors"
	"path/filepath"
	"strings"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/command"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dashtest"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/keystore"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/systemdcreds"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/systemdcredstest"
)

var errNoSessionBus = errors.New("dbus: no session bus")

// newHeadlessBench is a bench whose keychain has no Secret Service, with a
// fake systemd-creds as the fallback.
func newHeadlessBench(t *testing.T, server *dashtest.Server) (bench, *systemdcredstest.Runner) {
	t.Helper()

	b := newBench(t, server)
	b.keys.writeProbe = errNoSessionBus
	runner := &systemdcredstest.Runner{}
	credentials := systemdcreds.Store{Runner: runner, Path: filepath.Join(b.dir, "bench-daemon", "bench-api-key.cred")}
	b.daemon.Keys = keystore.New(b.keys, credentials)
	return b, runner
}

func TestPairOnAHeadlessMachineKeepsTheKeyInSystemdCredsOnly(t *testing.T) {
	server := newServer(t, dashtest.Options{})
	b, _ := newHeadlessBench(t, server)

	if err := b.daemon.Pair(t.Context(), server.URL); err != nil {
		t.Fatalf("Pair() failed: %v", err)
	}

	if found := filesContaining(t, b.dir, secretKey); len(found) > 0 {
		t.Errorf("key was written in plain text to files %v, want none", found)
	}
	if b.keys.key != "" {
		t.Errorf("key was stored in the keychain, want systemd-creds only")
	}
	if !strings.Contains(b.out.String(), "The key is encrypted with systemd-creds at") {
		t.Errorf("Pair() output = %q, want it to name systemd-creds", b.out.String())
	}
	if strings.Contains(b.out.String(), secretKey) {
		t.Errorf("output shows the key: %q", b.out.String())
	}
}

func TestStatusNamesTheStoreThatHoldsTheKey(t *testing.T) {
	server := newServer(t, dashtest.Options{})
	b, _ := newHeadlessBench(t, server)
	if err := b.daemon.Pair(t.Context(), server.URL); err != nil {
		t.Fatalf("Pair() failed: %v", err)
	}
	b.out.Reset()

	if err := b.daemon.Status(t.Context()); err != nil {
		t.Fatalf("Status() failed: %v", err)
	}

	if !strings.Contains(b.out.String(), "The key is encrypted with systemd-creds at") {
		t.Errorf("Status() output = %q, want it to name systemd-creds", b.out.String())
	}
}

func TestStatusNamesTheKeychainWhenItHoldsTheKey(t *testing.T) {
	server := newServer(t, dashtest.Options{})
	b := newBench(t, server)
	if err := b.daemon.Pair(t.Context(), server.URL); err != nil {
		t.Fatalf("Pair() failed: %v", err)
	}
	b.out.Reset()

	if err := b.daemon.Status(t.Context()); err != nil {
		t.Fatalf("Status() failed: %v", err)
	}

	if !strings.Contains(b.out.String(), "The key is in the memory keychain.") {
		t.Errorf("Status() output = %q, want it to name the keychain", b.out.String())
	}
}

func TestUnpairOnAHeadlessMachineDeletesTheCredential(t *testing.T) {
	server := newServer(t, dashtest.Options{})
	b, _ := newHeadlessBench(t, server)
	if err := b.daemon.Pair(t.Context(), server.URL); err != nil {
		t.Fatalf("Pair() failed: %v", err)
	}

	if err := b.daemon.Unpair(t.Context()); err != nil {
		t.Fatalf("Unpair() failed: %v", err)
	}

	if err := b.daemon.Status(t.Context()); !errors.Is(err, command.ErrNotPaired) {
		t.Errorf("Status() after Unpair() error = %v, want %v", err, command.ErrNotPaired)
	}
	if _, err := b.daemon.Keys.Key(t.Context()); err == nil {
		t.Errorf("Key() after Unpair() succeeded, want no key")
	}
}

func TestPairRefusesWithBothOptionsWhenNeitherStoreIsAvailable(t *testing.T) {
	server := newServer(t, dashtest.Options{})
	b, runner := newHeadlessBench(t, server)
	runner.Err = errors.New("unknown option --user")

	err := b.daemon.Pair(t.Context(), server.URL)

	if _, ok := errors.AsType[*keystore.UnavailableError](err); !ok {
		t.Fatalf("Pair() error = %v, want an *keystore.UnavailableError", err)
	}
	for _, want := range []string{"gnome-keyring", "systemd-creds", "systemd 256"} {
		if !strings.Contains(err.Error(), want) {
			t.Errorf("Pair() error = %q, want it to contain %q", err, want)
		}
	}
	if got := server.Polls(); got != 0 {
		t.Errorf("polls = %d, want 0", got)
	}
	if b.out.Len() != 0 {
		t.Errorf("Pair() printed %q, want nothing before refusing", b.out.String())
	}
}
