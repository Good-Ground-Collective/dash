package command_test

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/command"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dashtest"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/settings"
)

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

func TestStatusWithoutAKeyNamesTheKeychainSearched(t *testing.T) {
	server := newServer(t, dashtest.Options{})
	b := newBench(t, server)
	if err := b.daemon.Pair(t.Context(), server.URL); err != nil {
		t.Fatalf("Pair() failed: %v", err)
	}
	b.keys.key = ""

	err := b.daemon.Status(t.Context())

	if !errors.Is(err, command.ErrNotPaired) {
		t.Fatalf("Status() error = %v, want %v", err, command.ErrNotPaired)
	}
	if !strings.Contains(err.Error(), "in the memory keychain") {
		t.Errorf("Status() error = %q, want it to name the keychain searched", err)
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
	if err != nil && strings.Contains(b.out.String(), err.Error()) {
		t.Errorf("status output %q repeats the error text %q", b.out.String(), err.Error())
	}
	if strings.Contains(b.out.String(), secretKey) {
		t.Errorf("status output shows the key: %q", b.out.String())
	}
}

func TestStatusWhenDashDoesNotAnswerInTime(t *testing.T) {
	server := newServer(t, dashtest.Options{})
	b := newBench(t, server)
	if err := b.daemon.Pair(t.Context(), server.URL); err != nil {
		t.Fatalf("Pair() failed: %v", err)
	}

	release := make(chan struct{})
	stuck := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { <-release }))
	t.Cleanup(stuck.Close)
	t.Cleanup(func() { close(release) })
	if err := b.daemon.Settings.Save(settings.Settings{APIURL: stuck.URL, BenchID: "bench-7"}); err != nil {
		t.Fatalf("Save() failed: %v", err)
	}
	b.daemon.HTTPClient = &http.Client{Timeout: 50 * time.Millisecond}
	b.out.Reset()

	err := b.daemon.Status(t.Context())

	if err == nil || !strings.Contains(b.out.String(), "Could not reach Dash") {
		t.Errorf("Status() = %v with output %q, want an error saying Dash could not be reached", err, b.out.String())
	}
}

func TestStatusSaysWhereTheServiceLogs(t *testing.T) {
	server := newServer(t, dashtest.Options{})
	b := newBench(t, server)
	if err := b.daemon.Pair(t.Context(), server.URL); err != nil {
		t.Fatalf("Pair() failed: %v", err)
	}

	b.out.Reset()
	if err := b.daemon.Status(t.Context()); err != nil {
		t.Fatalf("Status() failed: %v", err)
	}
	if !strings.Contains(b.out.String(), "Service not installed") {
		t.Errorf("Status() output = %q, want it to say the service is not installed", b.out.String())
	}

	if err := b.daemon.Install(t.Context(), false, false); err != nil {
		t.Fatalf("Install() failed: %v", err)
	}
	b.out.Reset()
	if err := b.daemon.Status(t.Context()); err != nil {
		t.Fatalf("Status() failed: %v", err)
	}
	if !strings.Contains(b.out.String(), "Service installed at") || !strings.Contains(b.out.String(), "journalctl --user -u bench-daemon.service") {
		t.Errorf("Status() output = %q, want the unit path and where the journal is", b.out.String())
	}
}
