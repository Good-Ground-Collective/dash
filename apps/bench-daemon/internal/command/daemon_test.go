package command_test

import (
	"bytes"
	"context"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/command"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dashtest"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/keychain"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/pairing"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/settings"
)

const secretKey = "dash_bench_SECRET-KEY-VALUE"

type memoryKeys struct {
	key         string
	unavailable error
}

func (m *memoryKeys) CheckAvailable() error { return m.unavailable }

func (m *memoryKeys) Key() (string, error) {
	if m.key == "" {
		return "", keychain.ErrNoKey
	}
	return m.key, nil
}

func (m *memoryKeys) SaveKey(key string) error {
	m.key = key
	return nil
}

func (m *memoryKeys) DeleteKey() error {
	if m.key == "" {
		return keychain.ErrNoKey
	}
	m.key = ""
	return nil
}

type bench struct {
	daemon *command.Daemon
	keys   *memoryKeys
	out    *bytes.Buffer
	dir    string
}

func newBench(t *testing.T, server *dashtest.Server) bench {
	t.Helper()

	dir := t.TempDir()
	keys := &memoryKeys{}
	out := &bytes.Buffer{}
	daemon := &command.Daemon{
		Keys:             keys,
		Settings:         settings.NewFile(dir),
		Out:              out,
		OS:               "linux",
		WaitBetweenPolls: func(context.Context, time.Duration) error { return nil },
	}
	return bench{daemon: daemon, keys: keys, out: out, dir: dir}
}

func newServer(t *testing.T, options dashtest.Options) *dashtest.Server {
	t.Helper()
	options.APIKey = secretKey
	options.BenchID = "bench-7"
	return dashtest.New(t, options)
}

func filesContaining(t *testing.T, dir, text string) []string {
	t.Helper()

	var found []string
	err := filepath.WalkDir(dir, func(path string, entry fs.DirEntry, err error) error {
		if err != nil || entry.IsDir() {
			return err
		}
		content, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		if strings.Contains(string(content), text) {
			found = append(found, path)
		}
		return nil
	})
	if err != nil {
		t.Fatalf("walk %s: %v", dir, err)
	}
	return found
}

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

func TestStatusReportsPairedAfterPairing(t *testing.T) {
	server := newServer(t, dashtest.Options{})
	b := newBench(t, server)
	if err := b.daemon.Pair(t.Context(), server.URL); err != nil {
		t.Fatalf("Pair() failed: %v", err)
	}
	b.out.Reset()

	if err := b.daemon.Status(t.Context()); err != nil {
		t.Fatalf("Status() failed: %v", err)
	}

	if got := b.out.String(); !strings.Contains(got, `Paired as bench "bench-7"`) || !strings.Contains(got, "accepts the key") {
		t.Errorf("Status() output = %q, want paired and accepted", got)
	}
	if strings.Contains(b.out.String(), secretKey) {
		t.Errorf("status output shows the key: %q", b.out.String())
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

func TestStatusWhenNotPaired(t *testing.T) {
	b := newBench(t, newServer(t, dashtest.Options{}))

	err := b.daemon.Status(t.Context())

	if !errors.Is(err, command.ErrNotPaired) {
		t.Errorf("Status() error = %v, want %v", err, command.ErrNotPaired)
	}
	if !strings.Contains(b.out.String(), "Not paired") {
		t.Errorf("Status() output = %q, want it to say not paired", b.out.String())
	}
}

func TestStatusWhenDashRejectsTheKey(t *testing.T) {
	server := newServer(t, dashtest.Options{})
	b := newBench(t, server)
	if err := b.daemon.Pair(t.Context(), server.URL); err != nil {
		t.Fatalf("Pair() failed: %v", err)
	}
	b.keys.key = "a-key-dash-no-longer-knows"

	err := b.daemon.Status(t.Context())

	if !errors.Is(err, dash.ErrKeyRejected) {
		t.Errorf("Status() error = %v, want %v", err, dash.ErrKeyRejected)
	}
	if strings.Contains(b.out.String(), "a-key-dash-no-longer-knows") {
		t.Errorf("status output shows the key: %q", b.out.String())
	}
}

func TestStatusWhenDashCannotBeReached(t *testing.T) {
	server := newServer(t, dashtest.Options{})
	b := newBench(t, server)
	if err := b.daemon.Pair(t.Context(), server.URL); err != nil {
		t.Fatalf("Pair() failed: %v", err)
	}
	server.Close()
	b.out.Reset()

	err := b.daemon.Status(t.Context())

	if err == nil || !strings.Contains(b.out.String(), "Could not reach Dash") {
		t.Errorf("Status() = %v with output %q, want an error saying Dash could not be reached", err, b.out.String())
	}
	if strings.Contains(b.out.String(), secretKey) {
		t.Errorf("status output shows the key: %q", b.out.String())
	}
}

func TestUnpairRemovesTheKeyAndTheConfig(t *testing.T) {
	server := newServer(t, dashtest.Options{})
	b := newBench(t, server)
	if err := b.daemon.Pair(t.Context(), server.URL); err != nil {
		t.Fatalf("Pair() failed: %v", err)
	}

	for range 2 {
		if err := b.daemon.Unpair(); err != nil {
			t.Fatalf("Unpair() failed: %v", err)
		}
	}

	if b.keys.key != "" {
		t.Errorf("key still stored after Unpair()")
	}
	if err := b.daemon.Status(t.Context()); !errors.Is(err, command.ErrNotPaired) {
		t.Errorf("Status() after Unpair() error = %v, want %v", err, command.ErrNotPaired)
	}
}

func TestServeConnectsWithThePairedKey(t *testing.T) {
	server := newServer(t, dashtest.Options{})
	b := newBench(t, server)
	if err := b.daemon.Pair(t.Context(), server.URL); err != nil {
		t.Fatalf("Pair() failed: %v", err)
	}
	b.out.Reset()

	if err := b.daemon.Serve(t.Context()); err != nil {
		t.Fatalf("Serve() failed: %v", err)
	}

	if got := b.out.String(); !strings.Contains(got, "watching 2 processes, sampling every 30 seconds") {
		t.Errorf("Serve() output = %q, want the config Dash sent", got)
	}
}

func TestExecuteRunsTheNamedSubcommand(t *testing.T) {
	server := newServer(t, dashtest.Options{})
	b := newBench(t, server)

	if err := b.daemon.Execute(t.Context(), []string{"pair", "--api-url", server.URL}); err != nil {
		t.Fatalf("Execute(pair) failed: %v", err)
	}
	if err := b.daemon.Execute(t.Context(), []string{"status"}); err != nil {
		t.Errorf("Execute(status) failed: %v", err)
	}
	if err := b.daemon.Execute(t.Context(), []string{"unpair"}); err != nil {
		t.Errorf("Execute(unpair) failed: %v", err)
	}
}

func TestExecuteRejectsUnknownUsage(t *testing.T) {
	b := newBench(t, newServer(t, dashtest.Options{}))

	for _, args := range [][]string{nil, {"install"}, {"status", "extra"}, {"pair", "extra"}} {
		if err := b.daemon.Execute(t.Context(), args); !errors.Is(err, command.ErrUsage) {
			t.Errorf("Execute(%q) error = %v, want %v", args, err, command.ErrUsage)
		}
	}
}
