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

func TestPairPrintsTheLinkWithTheCodeInIt(t *testing.T) {
	tests := []struct {
		name     string
		options  dashtest.Options
		wantLink string
	}{
		{name: "complete link", options: dashtest.Options{}, wantLink: "/pair?user_code=KXQF7HPM"},
		{name: "falls back to the plain link", options: dashtest.Options{WithoutCompleteLink: true}, wantLink: "/pair"},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			server := newServer(t, tc.options)
			b := newBench(t, server)

			if err := b.daemon.Pair(t.Context(), server.URL); err != nil {
				t.Fatalf("Pair() failed: %v", err)
			}

			lines := strings.Split(b.out.String(), "\n")
			if lines[0] != "Open "+server.URL+tc.wantLink {
				t.Errorf("first line = %q, want it to open %q", lines[0], server.URL+tc.wantLink)
			}
			if lines[1] != "Code: KXQF-7HPM" {
				t.Errorf("second line = %q, want the code on its own line", lines[1])
			}
		})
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

func TestPairRefusesBeforeAskingDashWhenTheKeychainProbeFails(t *testing.T) {
	locked := &keychain.UnavailableError{OS: "darwin", Cause: errors.New("exit status 36")}
	tests := []struct {
		name         string
		writeProbe   error
		deleteProbe  error
		wantInErr    string
		wantItemLeft bool
	}{
		{name: "write fails", writeProbe: locked, wantInErr: "test write"},
		{name: "delete fails", deleteProbe: locked, wantInErr: "delete its test item", wantItemLeft: true},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			server := newServer(t, dashtest.Options{})
			b := newBench(t, server)
			b.keys.writeProbe = tc.writeProbe
			b.keys.deleteProbe = tc.deleteProbe

			err := b.daemon.Pair(t.Context(), server.URL)

			if _, ok := errors.AsType[*keychain.UnavailableError](err); !ok {
				t.Fatalf("Pair() error = %v, want an *keychain.UnavailableError", err)
			}
			if !strings.Contains(err.Error(), tc.wantInErr) || !strings.Contains(err.Error(), "exit status 36") {
				t.Errorf("Pair() error = %q, want it to contain %q and the cause", err, tc.wantInErr)
			}
			if b.out.Len() != 0 {
				t.Errorf("Pair() printed %q, want nothing before refusing", b.out.String())
			}
			if got := server.Polls(); got != 0 {
				t.Errorf("polls = %d, want 0", got)
			}
			if b.keys.probe != tc.wantItemLeft {
				t.Errorf("probe item present = %v, want %v", b.keys.probe, tc.wantItemLeft)
			}
			if _, loadErr := b.daemon.Settings.Load(); !errors.Is(loadErr, settings.ErrNotConfigured) {
				t.Errorf("config file exists after a refused pairing")
			}
		})
	}
}

func TestPairLeavesNoProbeItemBehindOnSuccess(t *testing.T) {
	server := newServer(t, dashtest.Options{})
	b := newBench(t, server)

	if err := b.daemon.Pair(t.Context(), server.URL); err != nil {
		t.Fatalf("Pair() error = %v", err)
	}

	if b.keys.probe {
		t.Errorf("probe item still in the keychain after pairing")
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
