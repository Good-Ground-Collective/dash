package command_test

import (
	"errors"
	"strings"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/command"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dashtest"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/keychain"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/pairing"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/settings"
)

func TestPairStoresTheKeyInTheKeychainOnly(t *testing.T) {
	server := newServer(t, dashtest.Options{PollAnswers: []dashtest.Answer{dashtest.Pending(), dashtest.Approved()}})
	b := newBench(t, server)

	if err := b.daemon.Pair(t.Context(), server.URL); err != nil {
		t.Fatalf("Pair() failed: %v", err)
	}

	if b.keys.key != secretKey {
		t.Errorf("stored key was not the one Dash issued")
	}
	if found := filesContaining(t, b.dir, secretKey); len(found) > 0 {
		t.Errorf("key was written to files %v, want none", found)
	}
	if strings.Contains(b.out.String(), secretKey) {
		t.Errorf("output shows the key: %q", b.out.String())
	}
	for _, want := range []string{"Code: KXQF-7HPM", "/pair", `bench "bench-7"`} {
		if !strings.Contains(b.out.String(), want) {
			t.Errorf("output = %q, want it to contain %q", b.out.String(), want)
		}
	}
}

func TestPairAgainReplacesTheKeyAndSaysSo(t *testing.T) {
	server := newServer(t, dashtest.Options{Rotated: true})
	b := newBench(t, server)
	b.keys.key = "old-key"

	if err := b.daemon.Pair(t.Context(), server.URL); err != nil {
		t.Fatalf("Pair() failed: %v", err)
	}

	if b.keys.key != secretKey {
		t.Errorf("stored key was not replaced by the one Dash issued")
	}
	if !strings.Contains(b.out.String(), "earlier key no longer works") {
		t.Errorf("output = %q, want it to say the earlier key was replaced", b.out.String())
	}
}

func TestPairReusesTheAPIURLFromAnEarlierPairing(t *testing.T) {
	server := newServer(t, dashtest.Options{})
	b := newBench(t, server)
	if err := b.daemon.Pair(t.Context(), server.URL); err != nil {
		t.Fatalf("first Pair() failed: %v", err)
	}

	if err := b.daemon.Pair(t.Context(), ""); err != nil {
		t.Errorf("Pair() without a URL failed: %v", err)
	}
}

func TestPairWithoutAnAPIURLAsksForOne(t *testing.T) {
	b := newBench(t, newServer(t, dashtest.Options{}))

	err := b.daemon.Pair(t.Context(), "")

	if !errors.Is(err, command.ErrNoAPIURL) {
		t.Errorf("Pair() error = %v, want %v", err, command.ErrNoAPIURL)
	}
}

func TestPairRefusesBeforeAskingDashWhenThereIsNoSecretStore(t *testing.T) {
	server := newServer(t, dashtest.Options{})
	b := newBench(t, server)
	b.keys.unavailable = &keychain.UnavailableError{OS: "linux", Cause: errors.New("no session bus")}

	err := b.daemon.Pair(t.Context(), server.URL)

	if _, ok := errors.AsType[*keychain.UnavailableError](err); !ok {
		t.Fatalf("Pair() error = %v, want an *keychain.UnavailableError", err)
	}
	if b.out.Len() != 0 {
		t.Errorf("Pair() printed %q, want nothing before refusing", b.out.String())
	}
	if got := server.Polls(); got != 0 {
		t.Errorf("polls = %d, want 0", got)
	}
	if _, loadErr := b.daemon.Settings.Load(); !errors.Is(loadErr, settings.ErrNotConfigured) {
		t.Errorf("config file exists after a refused pairing")
	}
}

func TestPairKeepsNothingWhenTheCodeIsDenied(t *testing.T) {
	server := newServer(t, dashtest.Options{PollAnswers: []dashtest.Answer{dashtest.Denied()}})
	b := newBench(t, server)

	err := b.daemon.Pair(t.Context(), server.URL)

	if !errors.Is(err, pairing.ErrDenied) {
		t.Errorf("Pair() error = %v, want %v", err, pairing.ErrDenied)
	}
	if b.keys.key != "" {
		t.Errorf("a key was stored after a denied pairing")
	}
	if _, loadErr := b.daemon.Settings.Load(); !errors.Is(loadErr, settings.ErrNotConfigured) {
		t.Errorf("config file exists after a denied pairing")
	}
}
