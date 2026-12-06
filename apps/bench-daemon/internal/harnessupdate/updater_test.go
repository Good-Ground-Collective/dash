package harnessupdate_test

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/harness"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/harnessupdate"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

type fakeLink struct {
	mu         sync.Mutex
	batches    []dash.CommandBatch
	fetchErr   error
	reportErrs []error
	fetches    int
	results    []standards.BenchCommandResultV2
	reported   chan struct{}

	// taken, when set, runs inside ReportResult as Dash takes a result, so a test
	// can look at the bench at that instant instead of racing the updater's next step.
	taken func()
}

func newFakeLink(batches ...dash.CommandBatch) *fakeLink {
	return &fakeLink{batches: batches, reported: make(chan struct{}, 100)}
}

func (l *fakeLink) FetchCommands(context.Context) (dash.CommandBatch, error) {
	l.mu.Lock()
	defer l.mu.Unlock()

	l.fetches++
	if l.fetchErr != nil {
		return dash.CommandBatch{}, l.fetchErr
	}
	if len(l.batches) == 0 {
		return dash.CommandBatch{}, nil
	}
	next := l.batches[0]
	l.batches = l.batches[1:]
	return next, nil
}

func (l *fakeLink) ReportResult(_ context.Context, message standards.BenchCommandResultV2) error {
	l.mu.Lock()
	defer l.mu.Unlock()

	if len(l.reportErrs) > 0 {
		err := l.reportErrs[0]
		l.reportErrs = l.reportErrs[1:]
		if err != nil {
			return err
		}
	}
	l.results = append(l.results, message)
	if l.taken != nil {
		l.taken()
	}
	l.reported <- struct{}{}
	return nil
}

func (l *fakeLink) fetchCount() int {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.fetches
}

type fakeActivity struct {
	mu        sync.Mutex
	busyUntil int
	asked     int
}

func (a *fakeActivity) Busy(string) bool {
	a.mu.Lock()
	defer a.mu.Unlock()

	a.asked++
	return a.asked <= a.busyUntil
}

// bench is a directory of stand-in programs, so no real harness, npm or brew is ever run.
type bench struct {
	t     *testing.T
	root  string
	bin   string
	state string
}

func newBench(t *testing.T) *bench {
	t.Helper()

	root := t.TempDir()
	b := &bench{t: t, root: root, bin: filepath.Join(root, "bin"), state: filepath.Join(root, "state")}
	for _, dir := range []string{b.bin, b.state} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	return b
}

func (b *bench) write(path, script string) {
	b.t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		b.t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte("#!/bin/sh\n"+script+"\n"), 0o755); err != nil {
		b.t.Fatal(err)
	}
}

// harnessAt installs a stand-in for a harness program at file, and links it into bin when file is elsewhere.
// Its `update` argument sets the version it prints to newVersion and prints updateOutput, then exits with updateExit.
func (b *bench) harnessAt(file, program, version, newVersion, updateOutput string, updateExit int) {
	b.t.Helper()

	versionFile := filepath.Join(b.state, program+".version")
	if err := os.WriteFile(versionFile, []byte(version+"\n"), 0o644); err != nil {
		b.t.Fatal(err)
	}
	b.write(file, fmt.Sprintf(`
echo "$@" >> %q
case "$1" in
  update|upgrade) printf '%%s\n' %q; echo %s > %q; exit %d ;;
  *) read -r version < %q; echo "$version" ;;
esac`, filepath.Join(b.state, program+".ran"), updateOutput, newVersion, versionFile, updateExit, versionFile))

	link := filepath.Join(b.bin, program)
	if file != link {
		if err := os.Symlink(file, link); err != nil {
			b.t.Fatal(err)
		}
	}
}

func (b *bench) installOwn(program, version, newVersion, output string, exit int) {
	b.harnessAt(filepath.Join(b.bin, program), program, version, newVersion, output, exit)
}

func (b *bench) installByNPM(program, version string) {
	b.harnessAt(filepath.Join(b.root, "lib", "node_modules", program, "cli.sh"), program, version, version, "", 0)
}

// tool installs a stand-in for npm or brew that records its arguments.
func (b *bench) tool(program, versionToWrite, harnessProgram string) {
	b.t.Helper()

	b.write(filepath.Join(b.bin, program), fmt.Sprintf(`
echo "$@" >> %q
echo %s > %q`, filepath.Join(b.state, program+".ran"), versionToWrite, filepath.Join(b.state, harnessProgram+".version")))
}

func (b *bench) ran(program string) []string {
	b.t.Helper()

	content, err := os.ReadFile(filepath.Join(b.state, program+".ran"))
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		b.t.Fatal(err)
	}
	return strings.Split(strings.TrimSpace(string(content)), "\n")
}

func (b *bench) updater(link harnessupdate.Link, activity harnessupdate.Activity) *harnessupdate.Updater {
	runner := harness.ExecRunner{Dirs: []string{b.bin}}
	return &harnessupdate.Updater{
		Link:        link,
		Activity:    activity,
		Runner:      runner,
		Finder:      harness.Finder{Runner: runner},
		Poll:        5 * time.Millisecond,
		IdleCheck:   2 * time.Millisecond,
		IdleTimeout: 200 * time.Millisecond,
		RunTimeout:  5 * time.Second,
		MinBackoff:  time.Millisecond,
		MaxBackoff:  5 * time.Millisecond,
	}
}

func command(id, harnessID string) dash.Command {
	return dash.Command{CommandID: id, HarnessID: harnessID}
}

// runFor runs the updater until link has taken want results, and then stops it.
func runFor(t *testing.T, updater *harnessupdate.Updater, link *fakeLink, want int) []standards.BenchCommandResultV2 {
	t.Helper()

	ctx, stop := context.WithCancel(t.Context())
	defer stop()

	done := make(chan struct{})
	go func() {
		updater.Run(ctx)
		close(done)
	}()

	for range want {
		select {
		case <-link.reported:
		case <-time.After(10 * time.Second):
			t.Fatalf("Dash took fewer than %d results in time", want)
		}
	}
	stop()
	<-done

	link.mu.Lock()
	defer link.mu.Unlock()
	return append([]standards.BenchCommandResultV2(nil), link.results...)
}

func TestUpdatesAHarnessThroughItsOwnInstaller(t *testing.T) {
	b := newBench(t)
	b.installOwn("claude", "2.1.0", "2.2.0", "Updated to 2.2.0", 0)
	link := newFakeLink(dash.CommandBatch{Commands: []dash.Command{command("c1", "claude-code")}})

	results := runFor(t, b.updater(link, nil), link, 1)

	got := results[0].Payload
	if got.Outcome != standards.BenchCommandResultV2PayloadOutcomeUpdated || got.ExitStatus == nil || *got.ExitStatus != 0 {
		t.Errorf("result = %+v, want updated with exit status 0", got)
	}
	if got.CommandID != "c1" || got.HarnessID != "claude-code" {
		t.Errorf("result answers %s for %s, want c1 for claude-code", got.CommandID, got.HarnessID)
	}
	if got.VersionAfter == nil || *got.VersionAfter != "2.2.0" {
		t.Errorf("versionAfter = %v, want 2.2.0 read again after the update", got.VersionAfter)
	}
	if got.OutputTail != "Updated to 2.2.0" {
		t.Errorf("outputTail = %q, want the command's output", got.OutputTail)
	}
	if diff := cmp.Diff([]string{"update", "--version"}, b.ran("claude")); diff != "" {
		t.Errorf("claude was run with (-want +got):\n%s", diff)
	}
}

func TestUpdatesANPMInstallWithTheAllowlistedNPMCommand(t *testing.T) {
	b := newBench(t)
	b.installByNPM("claude", "2.1.0")
	b.tool("npm", "2.3.0", "claude")
	link := newFakeLink(dash.CommandBatch{Commands: []dash.Command{command("c1", "claude-code")}})

	results := runFor(t, b.updater(link, nil), link, 1)

	if diff := cmp.Diff([]string{"install --global @anthropic-ai/claude-code@latest"}, b.ran("npm")); diff != "" {
		t.Errorf("npm was run with (-want +got):\n%s", diff)
	}
	if got := results[0].Payload; got.Outcome != standards.BenchCommandResultV2PayloadOutcomeUpdated || got.VersionAfter == nil || *got.VersionAfter != "2.3.0" {
		t.Errorf("result = %+v, want updated to 2.3.0", got)
	}
}

func TestUpdatesAHomebrewInstallWithTheAllowlistedBrewCommand(t *testing.T) {
	b := newBench(t)
	b.harnessAt(filepath.Join(b.root, "Cellar", "codex", "0.40.0", "bin", "codex"), "codex", "0.40.0", "0.40.0", "", 0)
	b.tool("brew", "0.41.0", "codex")
	link := newFakeLink(dash.CommandBatch{Commands: []dash.Command{command("c1", "codex")}})

	results := runFor(t, b.updater(link, nil), link, 1)

	if diff := cmp.Diff([]string{"upgrade codex"}, b.ran("brew")); diff != "" {
		t.Errorf("brew was run with (-want +got):\n%s", diff)
	}
	if got := results[0].Payload; got.Outcome != standards.BenchCommandResultV2PayloadOutcomeUpdated {
		t.Errorf("outcome = %s, want updated", got.Outcome)
	}
}

func TestRefusesAHarnessIdOutsideTheAllowlistAndRunsNothing(t *testing.T) {
	b := newBench(t)
	b.installOwn("claude", "2.1.0", "2.2.0", "", 0)
	b.installOwn("aider", "0.80.0", "0.81.0", "", 0)
	b.tool("npm", "9.9.9", "claude")
	link := newFakeLink(dash.CommandBatch{Commands: []dash.Command{
		command("c1", "aider"),
		command("c2", "rm-rf"),
		command("c3", "../../bin/sh"),
	}})

	results := runFor(t, b.updater(link, nil), link, 3)

	for _, result := range results {
		payload := result.Payload
		if payload.Outcome != standards.BenchCommandResultV2PayloadOutcomeFailed || payload.ExitStatus != nil {
			t.Errorf("result for %s = %+v, want failed with no exit status", payload.HarnessID, payload)
		}
		if !strings.Contains(payload.OutputTail, "Nothing ran") {
			t.Errorf("outputTail for %s = %q, want it to say nothing ran", payload.HarnessID, payload.OutputTail)
		}
	}
	for _, program := range []string{"aider", "claude", "npm"} {
		if ran := b.ran(program); len(ran) > 0 {
			t.Errorf("%s was run %q, want nothing run for a refused id", program, ran)
		}
	}
}

func TestRefusesACommandThatCarriesACommandLine(t *testing.T) {
	b := newBench(t)
	b.installOwn("claude", "2.1.0", "2.2.0", "", 0)
	refused := command("c1", "claude-code")
	refused.CarriesCommandLine = true
	link := newFakeLink(dash.CommandBatch{Commands: []dash.Command{refused}})

	results := runFor(t, b.updater(link, nil), link, 1)

	if got := results[0].Payload.Outcome; got != standards.BenchCommandResultV2PayloadOutcomeFailed {
		t.Errorf("outcome = %s, want failed", got)
	}
	if ran := b.ran("claude"); len(ran) > 0 {
		t.Errorf("claude was run %q, want nothing run", ran)
	}
}

func TestRefusesAHarnessInstalledInAWayTheAllowlistDoesNotUpdate(t *testing.T) {
	b := newBench(t)
	b.installOwn("codex", "0.40.0", "0.41.0", "", 0)
	link := newFakeLink(dash.CommandBatch{Commands: []dash.Command{command("c1", "codex")}})

	results := runFor(t, b.updater(link, nil), link, 1)

	if got := results[0].Payload; got.Outcome != standards.BenchCommandResultV2PayloadOutcomeFailed || !strings.Contains(got.OutputTail, "Nothing ran") {
		t.Errorf("result = %+v, want failed with nothing run", got)
	}
	if ran := b.ran("codex"); len(ran) > 0 {
		t.Errorf("codex was run %q, want nothing run", ran)
	}
}

func TestFailsAHarnessThatIsNotInstalled(t *testing.T) {
	b := newBench(t)
	link := newFakeLink(dash.CommandBatch{Commands: []dash.Command{command("c1", "claude-code")}})

	results := runFor(t, b.updater(link, nil), link, 1)

	if got := results[0].Payload; got.Outcome != standards.BenchCommandResultV2PayloadOutcomeFailed || !strings.Contains(got.OutputTail, "not installed") {
		t.Errorf("result = %+v, want failed because the harness is not installed", got)
	}
}

func TestReportsAFailedUpdateWithItsExitStatusAndOutput(t *testing.T) {
	b := newBench(t)
	b.installOwn("claude", "2.1.0", "2.1.0", "network unreachable", 3)
	link := newFakeLink(dash.CommandBatch{Commands: []dash.Command{command("c1", "claude-code")}})

	results := runFor(t, b.updater(link, nil), link, 1)

	got := results[0].Payload
	if got.Outcome != standards.BenchCommandResultV2PayloadOutcomeFailed || got.ExitStatus == nil || *got.ExitStatus != 3 {
		t.Errorf("result = %+v, want failed with exit status 3", got)
	}
	if got.OutputTail != "network unreachable" {
		t.Errorf("outputTail = %q, want the command's output", got.OutputTail)
	}
}

func TestMasksSecretsInTheOutputItReports(t *testing.T) {
	b := newBench(t)
	b.installOwn("claude", "2.1.0", "2.1.0", "using NPM_TOKEN=npm_abcdefghijklmnop and Authorization: Bearer abc.def.ghi", 1)
	link := newFakeLink(dash.CommandBatch{Commands: []dash.Command{command("c1", "claude-code")}})

	results := runFor(t, b.updater(link, nil), link, 1)

	tail := results[0].Payload.OutputTail
	for _, leaked := range []string{"npm_abcdefghijklmnop", "abc.def.ghi"} {
		if strings.Contains(tail, leaked) {
			t.Errorf("outputTail = %q, want %q masked", tail, leaked)
		}
	}
}

func TestWaitsUntilNoAgentUsingTheHarnessIsWorking(t *testing.T) {
	b := newBench(t)
	b.installOwn("claude", "2.1.0", "2.2.0", "ok", 0)
	link := newFakeLink(dash.CommandBatch{Commands: []dash.Command{command("c1", "claude-code")}})
	activity := &fakeActivity{busyUntil: 5}

	results := runFor(t, b.updater(link, activity), link, 1)

	if got := results[0].Payload.Outcome; got != standards.BenchCommandResultV2PayloadOutcomeUpdated {
		t.Errorf("outcome = %s, want updated once the harness was idle", got)
	}
	if activity.asked < 6 {
		t.Errorf("activity was asked %d times, want it asked until the harness was idle", activity.asked)
	}
}

func TestDefersAnUpdateWhenTheHarnessStaysBusyPastTheTimeout(t *testing.T) {
	b := newBench(t)
	b.installOwn("claude", "2.1.0", "2.2.0", "ok", 0)
	link := newFakeLink(dash.CommandBatch{Commands: []dash.Command{command("c1", "claude-code")}})
	updater := b.updater(link, &fakeActivity{busyUntil: 1 << 30})
	updater.IdleTimeout = 30 * time.Millisecond

	results := runFor(t, updater, link, 1)

	got := results[0].Payload
	if got.Outcome != standards.BenchCommandResultV2PayloadOutcomeDeferred || got.ExitStatus != nil || got.VersionAfter != nil {
		t.Errorf("result = %+v, want deferred with no exit status or version", got)
	}
	if ran := b.ran("claude"); len(ran) > 0 {
		t.Errorf("claude was run %q, want nothing run for a deferred update", ran)
	}
}

func TestRunsUpdatesOneAtATimeInTheOrderDashGaveThem(t *testing.T) {
	b := newBench(t)
	b.installOwn("claude", "2.1.0", "2.2.0", "claude done", 0)
	b.installOwn("opencode", "1.0.0", "1.1.0", "opencode done", 0)
	link := newFakeLink(dash.CommandBatch{Commands: []dash.Command{command("c1", "opencode"), command("c2", "claude-code")}})

	results := runFor(t, b.updater(link, nil), link, 2)

	got := []string{results[0].Payload.CommandID, results[1].Payload.CommandID}
	if diff := cmp.Diff([]string{"c1", "c2"}, got); diff != "" {
		t.Errorf("results came in this order (-want +got):\n%s", diff)
	}
}

func TestKeepsAResultDashDidNotTakeAndSendsItBeforeAnythingElseWithoutRunningTheUpdateAgain(t *testing.T) {
	b := newBench(t)
	b.installOwn("claude", "2.1.0", "2.2.0", "ok", 0)
	update := dash.CommandBatch{Commands: []dash.Command{command("c1", "claude-code")}}
	link := newFakeLink(update, update)
	link.reportErrs = []error{errors.New("Dash is down")}
	var runsWhenTaken []string
	link.taken = func() { runsWhenTaken = b.ran("claude") }

	results := runFor(t, b.updater(link, nil), link, 1)

	if got := results[0].Payload.CommandID; got != "c1" {
		t.Errorf("result answers %s, want c1", got)
	}
	if runs := len(runsWhenTaken); runs != 2 {
		t.Errorf("claude had run %d times when Dash took the result, want 2 (one update and one version read), so the update ran once", runs)
	}
}

func TestDropsAResultDashRefusesAsInvalid(t *testing.T) {
	b := newBench(t)
	b.installOwn("claude", "2.1.0", "2.2.0", "ok", 0)
	link := newFakeLink(
		dash.CommandBatch{Commands: []dash.Command{command("c1", "claude-code")}},
		dash.CommandBatch{Commands: []dash.Command{command("c2", "claude-code")}},
	)
	link.reportErrs = []error{&dash.StatusError{Path: "/api/benches/b/commands/results", Status: http.StatusNotFound}}

	results := runFor(t, b.updater(link, nil), link, 1)

	if got := results[0].Payload.CommandID; got != "c2" {
		t.Errorf("first result Dash took answers %s, want c2: c1 was refused and dropped", got)
	}
}

func TestKeepsAskingWhenTheBenchWasNotPairedForUpdates(t *testing.T) {
	b := newBench(t)
	link := newFakeLink()
	link.fetchErr = dash.ErrHarnessUpdatesNotGranted
	updater := b.updater(link, nil)

	ctx, stop := context.WithTimeout(t.Context(), 100*time.Millisecond)
	defer stop()
	updater.Run(ctx)

	if link.fetchCount() != 1 {
		t.Errorf("Dash was asked %d times, want 1: a bench without permission backs off for ten minutes", link.fetchCount())
	}
}

func TestRetriesWhenDashCannotBeReached(t *testing.T) {
	b := newBench(t)
	link := newFakeLink()
	link.fetchErr = errors.New("reach Dash: connection refused")
	updater := b.updater(link, nil)

	ctx, stop := context.WithTimeout(t.Context(), 100*time.Millisecond)
	defer stop()
	updater.Run(ctx)

	if link.fetchCount() < 3 {
		t.Errorf("Dash was asked %d times, want it retried with backoff", link.fetchCount())
	}
}

func TestAllowlistNamesOnlyFixedProgramsAndArguments(t *testing.T) {
	for _, entry := range harnessupdate.Allowlist() {
		for how, update := range entry.Updates {
			allowed := update.Program == "npm" || update.Program == "brew" || update.Program == entry.Program
			if !allowed {
				t.Errorf("%s via %s runs %q, want npm, brew or the harness itself", entry.ID, how, update.Program)
			}
			for _, arg := range append([]string{update.Program}, update.Args...) {
				if strings.ContainsAny(arg, " \t\n;&|$`<>()\\\"'*?") {
					t.Errorf("%s via %s has argument %q with characters a shell would read", entry.ID, how, arg)
				}
			}
		}
	}
}

func TestEveryAllowlistedHarnessIsOneTheDaemonFinds(t *testing.T) {
	found := map[string]string{}
	for _, known := range harness.Allowlist() {
		found[known.ID] = known.Program
	}
	for _, entry := range harnessupdate.Allowlist() {
		if found[entry.ID] != entry.Program {
			t.Errorf("%s updates program %q, but the daemon finds it as %q", entry.ID, entry.Program, found[entry.ID])
		}
	}
}

func TestFindRefusesAnIdItDoesNotList(t *testing.T) {
	for _, id := range []string{"", "Claude-Code", "claude-code ", "claude", "claude-code; rm -rf /", "../claude-code"} {
		if _, listed := harnessupdate.Find(id); listed {
			t.Errorf("Find(%q) listed it, want only exact allowlist ids", id)
		}
	}
	if _, listed := harnessupdate.Find("claude-code"); !listed {
		t.Error("Find(claude-code) did not list it")
	}
}

func TestInstallOfReadsHowAHarnessWasInstalledFromWhereItIs(t *testing.T) {
	tests := map[string]harnessupdate.Install{
		"/opt/homebrew/lib/node_modules/@openai/codex/bin/codex.js":          harnessupdate.NPM,
		"/opt/homebrew/Cellar/codex/0.40.0/bin/codex":                        harnessupdate.Homebrew,
		"/opt/homebrew/Caskroom/claude-code/2.1.0/claude":                    harnessupdate.Homebrew,
		"/Users/ada/.local/share/claude/versions/2.1.0":                      harnessupdate.OwnInstaller,
		"/Users/ada/.nvm/versions/node/v24/lib/node_modules/opencode-ai/bin": harnessupdate.NPM,
	}
	for resolved, want := range tests {
		if got := harnessupdate.InstallOf(resolved); got != want {
			t.Errorf("InstallOf(%q) = %s, want %s", resolved, got, want)
		}
	}
}

func TestTailKeepsTheEndWithinDashsLengthLimit(t *testing.T) {
	long := strings.Repeat("a", 5000) + "the end"

	got := harnessupdate.Tail(long)
	emoji := harnessupdate.Tail(strings.Repeat("😀", 3000))

	if len(got) != 4000 || !strings.HasSuffix(got, "the end") {
		t.Errorf("Tail kept %d bytes ending %q, want the last 4000 characters", len(got), got[len(got)-7:])
	}
	if units := 2 * len([]rune(emoji)); units > 4000 {
		t.Errorf("Tail kept %d UTF-16 code units, want at most 4000", units)
	}
}
