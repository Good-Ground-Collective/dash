package harnessupdate_test

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/harnessupdate"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

type fakeDaemon struct {
	mu       sync.Mutex
	service  bool
	update   harnessupdate.DaemonUpdate
	err      error
	updates  int
	restarts int
	events   []string
}

func (d *fakeDaemon) RunsAsService() bool { return d.service }

func (d *fakeDaemon) Update(context.Context) (harnessupdate.DaemonUpdate, error) {
	d.mu.Lock()
	defer d.mu.Unlock()
	d.updates++
	d.events = append(d.events, "update")
	return d.update, d.err
}

func (d *fakeDaemon) restart() {
	d.mu.Lock()
	defer d.mu.Unlock()
	d.restarts++
	d.events = append(d.events, "restart")
}

func (b *bench) actionUpdater(link harnessupdate.Link, daemon *fakeDaemon) *harnessupdate.Updater {
	updater := b.updater(link, nil)
	updater.Home = filepath.Join(b.root, "home")
	updater.Daemon = daemon
	updater.Restart = daemon.restart
	return updater
}

func (b *bench) pluginCache(versions ...string) []string {
	b.t.Helper()

	var entries []string
	for _, version := range versions {
		install := filepath.Join(b.root, "cache", "flight-rules", version)
		b.write(filepath.Join(install, "bin", "flight-rules.mjs"), "exit 0")
		entries = append(entries, fmt.Sprintf(`{"id":"flight-rules@flight-rules","version":%q,"installPath":%q}`, version, install))
	}
	entries = append(entries, `{"id":"dash-heartbeats@dash","version":"9.9.9","installPath":"/nowhere"}`)
	return entries
}

// claudePlugins installs a stand-in claude that records each call, lists the entries, and exits 1 on the call that equals failing.
func (b *bench) claudePlugins(entries []string, failing string) {
	b.t.Helper()

	b.write(filepath.Join(b.bin, "claude"), fmt.Sprintf(`
echo "$@" >> %q
if [ "$*" = %q ]; then echo "step went wrong"; exit 1; fi
if [ "$*" = "plugin list --json" ]; then echo '[%s]'; fi`,
		filepath.Join(b.state, "claude.ran"), failing, strings.Join(entries, ",")))
}

func (b *bench) link() string {
	return filepath.Join(b.root, "home", ".local", "bin", "flight-rules")
}

func TestUpdatesTheDaemonReportsItThenRestarts(t *testing.T) {
	b := newBench(t)
	daemon := &fakeDaemon{service: true, update: harnessupdate.DaemonUpdate{Version: "0.3.0", Replaced: true}}
	link := newFakeLink(dash.CommandBatch{Commands: []dash.Command{command("c1", "bench-daemon")}})
	link.taken = func() { daemon.events = append(daemon.events, "reported") }

	results := runFor(t, b.actionUpdater(link, daemon), link, 1)

	got := results[0].Payload
	if got.Outcome != standards.BenchCommandResultV2PayloadOutcomeUpdated || got.VersionAfter == nil || *got.VersionAfter != "0.3.0" {
		t.Errorf("result = %+v, want updated at 0.3.0", got)
	}
	if diff := cmp.Diff([]string{"update", "reported", "restart"}, daemon.events); diff != "" {
		t.Errorf("order of events (-want +got):\n%s", diff)
	}
}

func TestReportsACurrentDaemonAsUpdatedAndDoesNotRestart(t *testing.T) {
	b := newBench(t)
	daemon := &fakeDaemon{service: true, update: harnessupdate.DaemonUpdate{Version: "0.2.0"}}
	link := newFakeLink(dash.CommandBatch{Commands: []dash.Command{command("c1", "bench-daemon")}})

	results := runFor(t, b.actionUpdater(link, daemon), link, 1)

	got := results[0].Payload
	if got.Outcome != standards.BenchCommandResultV2PayloadOutcomeUpdated || got.VersionAfter == nil || *got.VersionAfter != "0.2.0" {
		t.Errorf("result = %+v, want updated at the current 0.2.0", got)
	}
	if daemon.restarts != 0 {
		t.Errorf("restarted %d times, want none for a current daemon", daemon.restarts)
	}
}

func TestRefusesToUpdateTheDaemonOutsideAServiceAndChangesNothing(t *testing.T) {
	b := newBench(t)
	daemon := &fakeDaemon{service: false}
	link := newFakeLink(dash.CommandBatch{Commands: []dash.Command{command("c1", "bench-daemon")}})

	results := runFor(t, b.actionUpdater(link, daemon), link, 1)

	got := results[0].Payload
	if got.Outcome != standards.BenchCommandResultV2PayloadOutcomeFailed || !strings.Contains(got.OutputTail, "not running as a service") {
		t.Errorf("result = %+v, want failed because the daemon is not a service", got)
	}
	if daemon.updates != 0 || daemon.restarts != 0 {
		t.Errorf("updated %d and restarted %d times, want neither", daemon.updates, daemon.restarts)
	}
}

func TestReportsAFailedDaemonUpdateAndDoesNotRestart(t *testing.T) {
	b := newBench(t)
	daemon := &fakeDaemon{service: true, err: errors.New("signature does not verify")}
	link := newFakeLink(dash.CommandBatch{Commands: []dash.Command{command("c1", "bench-daemon")}})

	results := runFor(t, b.actionUpdater(link, daemon), link, 1)

	got := results[0].Payload
	if got.Outcome != standards.BenchCommandResultV2PayloadOutcomeFailed || !strings.Contains(got.OutputTail, "signature does not verify") {
		t.Errorf("result = %+v, want failed with the reason", got)
	}
	if daemon.restarts != 0 {
		t.Errorf("restarted %d times, want none after a failed update", daemon.restarts)
	}
}

func TestRestartsOnlyOnceDashHasTakenTheResultOfADaemonUpdate(t *testing.T) {
	b := newBench(t)
	daemon := &fakeDaemon{service: true, update: harnessupdate.DaemonUpdate{Version: "0.3.0", Replaced: true}}
	link := newFakeLink(dash.CommandBatch{Commands: []dash.Command{command("c1", "bench-daemon")}})
	link.taken = func() { daemon.events = append(daemon.events, "reported") }
	link.reportErrs = []error{errors.New("Dash is down")}

	results := runFor(t, b.actionUpdater(link, daemon), link, 1)

	if len(results) != 1 || results[0].Payload.CommandID != "c1" {
		t.Fatalf("results = %+v, want the kept result for c1 delivered once Dash is back", results)
	}
	if diff := cmp.Diff([]string{"update", "reported", "restart"}, daemon.events); diff != "" {
		t.Errorf("order of events (-want +got):\n%s", diff)
	}
	if daemon.updates != 1 {
		t.Errorf("updated %d times, want the kept result sent without updating again", daemon.updates)
	}
}

func TestUpdatesThePluginsInOrderAndLinksTheNewestFlightRules(t *testing.T) {
	b := newBench(t)
	b.claudePlugins(b.pluginCache("3.9.0", "3.47.0"), "")
	link := newFakeLink(dash.CommandBatch{Commands: []dash.Command{command("c1", "claude-plugins")}})

	results := runFor(t, b.actionUpdater(link, &fakeDaemon{}), link, 1)

	want := []string{
		"plugin marketplace update flight-rules",
		"plugin marketplace update dash",
		"plugin update flight-rules@flight-rules",
		"plugin update dash-heartbeats@dash",
		"plugin list --json",
	}
	if diff := cmp.Diff(want, b.ran("claude")); diff != "" {
		t.Errorf("claude was run with (-want +got):\n%s", diff)
	}
	if got := results[0].Payload; got.Outcome != standards.BenchCommandResultV2PayloadOutcomeUpdated {
		t.Errorf("result = %+v, want updated", got)
	}
	target, err := os.Readlink(b.link())
	if err != nil {
		t.Fatalf("flight-rules link: %v", err)
	}
	if wantTarget := filepath.Join(b.root, "cache", "flight-rules", "3.47.0", "bin", "flight-rules.mjs"); target != wantTarget {
		t.Errorf("link points at %s, want %s", target, wantTarget)
	}
}

func TestReplacesAnExistingFlightRulesLink(t *testing.T) {
	b := newBench(t)
	b.claudePlugins(b.pluginCache("3.47.0"), "")
	if err := os.MkdirAll(filepath.Dir(b.link()), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink("/old/flight-rules", b.link()); err != nil {
		t.Fatal(err)
	}
	link := newFakeLink(dash.CommandBatch{Commands: []dash.Command{command("c1", "claude-plugins")}})

	runFor(t, b.actionUpdater(link, &fakeDaemon{}), link, 1)

	target, err := os.Readlink(b.link())
	if err != nil || !strings.HasSuffix(target, filepath.Join("3.47.0", "bin", "flight-rules.mjs")) {
		t.Errorf("link = %q, %v, want it re-pointed at 3.47.0", target, err)
	}
}

func TestNamesTheFailingPluginStepAndKeepsTheLinkUntouched(t *testing.T) {
	b := newBench(t)
	b.claudePlugins(b.pluginCache("3.47.0"), "plugin update flight-rules@flight-rules")
	link := newFakeLink(dash.CommandBatch{Commands: []dash.Command{command("c1", "claude-plugins")}})

	results := runFor(t, b.actionUpdater(link, &fakeDaemon{}), link, 1)

	got := results[0].Payload
	if got.Outcome != standards.BenchCommandResultV2PayloadOutcomeFailed || got.ExitStatus == nil || *got.ExitStatus != 1 {
		t.Errorf("result = %+v, want failed with exit status 1", got)
	}
	if !strings.Contains(got.OutputTail, "claude plugin update flight-rules@flight-rules") || !strings.Contains(got.OutputTail, "step went wrong") {
		t.Errorf("outputTail = %q, want the failing step and its output", got.OutputTail)
	}
	if diff := cmp.Diff([]string{
		"plugin marketplace update flight-rules",
		"plugin marketplace update dash",
		"plugin update flight-rules@flight-rules",
	}, b.ran("claude")); diff != "" {
		t.Errorf("claude was run with (-want +got):\n%s", diff)
	}
	if _, err := os.Lstat(b.link()); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("flight-rules link exists after a failed step: %v", err)
	}
}

func TestKeepsTheFailingStepInTheTailWhenOutputIsLong(t *testing.T) {
	const flood = `head -c 6000 /dev/zero | tr '\0' x; echo; echo END-OF-OUTPUT`
	cases := map[string]struct{ script, step string }{
		"plugin step": {
			script: `if [ "$*" = "plugin update flight-rules@flight-rules" ]; then ` + flood + `; exit 1; fi`,
			step:   "claude plugin update flight-rules@flight-rules",
		},
		"plugin list": {
			script: `if [ "$*" = "plugin list --json" ]; then ` + flood + `; exit 1; fi`,
			step:   "claude plugin list --json",
		},
	}
	for name, tc := range cases {
		t.Run(name, func(t *testing.T) {
			b := newBench(t)
			b.write(filepath.Join(b.bin, "claude"), tc.script)
			link := newFakeLink(dash.CommandBatch{Commands: []dash.Command{command("c1", "claude-plugins")}})

			results := runFor(t, b.actionUpdater(link, &fakeDaemon{}), link, 1)

			got := results[0].Payload
			if got.Outcome != standards.BenchCommandResultV2PayloadOutcomeFailed {
				t.Errorf("outcome = %s, want failed", got.Outcome)
			}
			if !strings.Contains(got.OutputTail, tc.step) || !strings.Contains(got.OutputTail, "END-OF-OUTPUT") {
				t.Errorf("outputTail does not hold both %q and the end of the output: %.200q", tc.step, got.OutputTail)
			}
			if got.OutputTail != harnessupdate.Tail(got.OutputTail) {
				t.Errorf("outputTail was not trimmed to the tail limit")
			}
		})
	}
}

func TestLeavesARegularFileAtTheFlightRulesLinkAlone(t *testing.T) {
	b := newBench(t)
	b.claudePlugins(b.pluginCache("3.47.0"), "")
	b.write(b.link(), "echo mine")
	link := newFakeLink(dash.CommandBatch{Commands: []dash.Command{command("c1", "claude-plugins")}})

	results := runFor(t, b.actionUpdater(link, &fakeDaemon{}), link, 1)

	if got := results[0].Payload; got.Outcome != standards.BenchCommandResultV2PayloadOutcomeFailed {
		t.Errorf("outcome = %s, want failed", got.Outcome)
	}
	if info, err := os.Lstat(b.link()); err != nil || info.Mode()&os.ModeSymlink != 0 {
		t.Errorf("the file at the link path was replaced: %v", err)
	}
}

func TestStillRefusesACommandLineOnAnAction(t *testing.T) {
	b := newBench(t)
	daemon := &fakeDaemon{service: true, update: harnessupdate.DaemonUpdate{Version: "0.3.0", Replaced: true}}
	refused := command("c1", "bench-daemon")
	refused.CarriesCommandLine = true
	link := newFakeLink(dash.CommandBatch{Commands: []dash.Command{refused, command("c2", "update-everything")}})

	results := runFor(t, b.actionUpdater(link, daemon), link, 2)

	for _, result := range results {
		if result.Payload.Outcome != standards.BenchCommandResultV2PayloadOutcomeFailed {
			t.Errorf("%s outcome = %s, want failed", result.Payload.CommandID, result.Payload.Outcome)
		}
	}
	if daemon.updates != 0 || daemon.restarts != 0 {
		t.Errorf("updated %d and restarted %d times, want neither", daemon.updates, daemon.restarts)
	}
}
