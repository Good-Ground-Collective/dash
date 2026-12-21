package command_test

import (
	"encoding/json"
	"os"
	"strings"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dashtest"
)

func pairedBench(t *testing.T) bench {
	t.Helper()

	server := newServer(t, dashtest.Options{})
	b := newBench(t, server)
	if err := b.daemon.Pair(t.Context(), server.URL); err != nil {
		t.Fatalf("Pair() failed: %v", err)
	}
	b.out.Reset()
	return b
}

func TestInstallTellsTheHooksTheServiceIsInstalled(t *testing.T) {
	b := pairedBench(t)

	if err := b.daemon.Install(t.Context(), false, false); err != nil {
		t.Fatalf("Install() failed: %v", err)
	}

	raw, err := os.ReadFile(b.state.ServiceMarker())
	if err != nil {
		t.Fatalf("Install() left no service marker for the hooks: %v", err)
	}
	var marker struct {
		ServiceUnit string `json:"serviceUnit"`
	}
	if err := json.Unmarshal(raw, &marker); err != nil || marker.ServiceUnit != b.daemon.Service.Definition.UnitPath() {
		t.Errorf("service marker = %s, %v, want it to name the service file %s", raw, err, b.daemon.Service.Definition.UnitPath())
	}
}

func TestInstallDryRunPrintsTheMarkerAndWritesNothing(t *testing.T) {
	b := pairedBench(t)

	if err := b.daemon.Install(t.Context(), true, false); err != nil {
		t.Fatalf("Install(dry run) failed: %v", err)
	}

	if _, err := os.Stat(b.state.ServiceMarker()); err == nil {
		t.Error("a dry run wrote the service marker")
	}
	if !strings.Contains(b.out.String(), "Would write "+b.state.ServiceMarker()) {
		t.Errorf("dry run output = %q, want it to say it would write the service marker", b.out.String())
	}
}

func TestUninstallHandsSendingBackToTheHooksRelay(t *testing.T) {
	b := pairedBench(t)
	if err := b.daemon.Install(t.Context(), false, false); err != nil {
		t.Fatalf("Install() failed: %v", err)
	}

	if err := b.daemon.Uninstall(t.Context(), false); err != nil {
		t.Fatalf("Uninstall() failed: %v", err)
	}

	if _, err := os.Stat(b.state.ServiceMarker()); !os.IsNotExist(err) {
		t.Errorf("service marker after uninstall: %v, want it removed so the hooks' relay sends again", err)
	}
}

func TestUninstallDryRunKeepsTheMarkerAndSaysItWouldRemoveIt(t *testing.T) {
	b := pairedBench(t)
	if err := b.daemon.Install(t.Context(), false, false); err != nil {
		t.Fatalf("Install() failed: %v", err)
	}
	b.out.Reset()

	if err := b.daemon.Uninstall(t.Context(), true); err != nil {
		t.Fatalf("Uninstall(dry run) failed: %v", err)
	}

	if _, err := os.Stat(b.state.ServiceMarker()); err != nil {
		t.Errorf("a dry run removed the service marker: %v", err)
	}
	if !strings.Contains(b.out.String(), "Would remove "+b.state.ServiceMarker()) {
		t.Errorf("dry run output = %q, want it to say it would remove the service marker", b.out.String())
	}
}

func TestUninstallRemovesAMarkerLeftWithoutTheService(t *testing.T) {
	b := pairedBench(t)
	if err := b.state.MarkServiceInstalled("/gone/bench-daemon.service"); err != nil {
		t.Fatal(err)
	}

	if err := b.daemon.Uninstall(t.Context(), false); err != nil {
		t.Fatalf("Uninstall() failed: %v", err)
	}

	if _, err := os.Stat(b.state.ServiceMarker()); !os.IsNotExist(err) {
		t.Errorf("service marker after uninstall: %v, want it removed", err)
	}
}

func TestStatusSaysWhereHeartbeatsComeFromAndWhatNameTheyReportUnder(t *testing.T) {
	b := pairedBench(t)
	b.daemon.Getenv = func(name string) string {
		if name == "DASH_REPORTER_NAME" {
			return "seth-laptop"
		}
		return ""
	}

	if err := b.daemon.Status(t.Context()); err != nil {
		t.Fatalf("Status() failed: %v", err)
	}

	want := `Forwarding heartbeats from ` + b.state.Root + `, reporting as "seth-laptop".`
	if !strings.Contains(b.out.String(), want) {
		t.Errorf("Status() output = %q, want it to contain %q", b.out.String(), want)
	}
}

func TestStatusSaysTheHooksRelayIsOffOnceTheServiceIsInstalled(t *testing.T) {
	b := pairedBench(t)
	if err := b.daemon.Install(t.Context(), false, false); err != nil {
		t.Fatalf("Install() failed: %v", err)
	}
	b.out.Reset()

	if err := b.daemon.Status(t.Context()); err != nil {
		t.Fatalf("Status() failed: %v", err)
	}

	if !strings.Contains(b.out.String(), "relay is off") {
		t.Errorf("Status() output = %q, want it to say the hooks' relay is off", b.out.String())
	}
}
