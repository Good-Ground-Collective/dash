package harness_test

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/harness"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const pluginListing = `[
  {"id":"superpowers@claude-plugins-official","version":"7.0.2"},
  {"id":"dash-heartbeats@dash","version":"1.21.0","scope":"user"},
  {"id":"flight-rules@flight-rules","version":"3.39.0"}
]`

func readerPrinting(t *testing.T, listing string) *harness.PluginReader {
	t.Helper()

	dir := t.TempDir()
	writeProgram(t, dir, "claude", "[ \"$1 $2 $3\" = \"plugin list --json\" ] && printf '%s\\n' '"+listing+"'")
	return &harness.PluginReader{Runner: harness.ExecRunner{Dirs: []string{dir}}}
}

func writeHooksInstall(t *testing.T, install, version string) {
	t.Helper()

	dir := filepath.Join(install, "node_modules", "@good-ground-collective", "dash-hooks")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "package.json"), []byte(`{"name":"@good-ground-collective/dash-hooks","version":"`+version+`"}`), 0o644); err != nil {
		t.Fatal(err)
	}
}

func TestPluginReaderKeepsOnlyTheTrackedPluginsInTrackedOrder(t *testing.T) {
	got := readerPrinting(t, pluginListing).Read(t.Context())

	want := []standards.BenchInfoV1PayloadPluginsElem{
		{ID: "flight-rules@flight-rules", Version: "3.39.0"},
		{ID: "dash-heartbeats@dash", Version: "1.21.0"},
	}
	if diff := cmp.Diff(want, got.Plugins); diff != "" {
		t.Errorf("Read() plugins (-want +got):\n%s", diff)
	}
}

func TestPluginReaderReadsAListingLargerThanAVersionLine(t *testing.T) {
	padding := `{"id":"filler@market","version":"1.0.0","summary":"x"}`
	listing := "[" + padding
	for range 200 {
		listing += "," + padding
	}
	listing += `,{"id":"dash-heartbeats@dash","version":"1.21.0"}]`

	got := readerPrinting(t, listing).Read(t.Context())

	want := []standards.BenchInfoV1PayloadPluginsElem{{ID: "dash-heartbeats@dash", Version: "1.21.0"}}
	if diff := cmp.Diff(want, got.Plugins); diff != "" {
		t.Errorf("Read() plugins (-want +got):\n%s", diff)
	}
}

func TestPluginReaderLeavesPluginsOutWhenClaudeCannotAnswer(t *testing.T) {
	tests := []struct {
		name   string
		reader *harness.PluginReader
	}{
		{"claude is not installed", &harness.PluginReader{Runner: harness.ExecRunner{Dirs: []string{t.TempDir()}}}},
		{"the listing is not JSON", readerPrinting(t, "not json")},
		{"the command fails", func() *harness.PluginReader {
			dir := t.TempDir()
			writeProgram(t, dir, "claude", "exit 3")
			return &harness.PluginReader{Runner: harness.ExecRunner{Dirs: []string{dir}}}
		}()},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			if got := test.reader.Read(t.Context()).Plugins; got != nil {
				t.Errorf("Read() plugins = %v, want none", got)
			}
		})
	}
}

func TestPluginReaderSkipsAPluginWithNoVersion(t *testing.T) {
	got := readerPrinting(t, `[{"id":"flight-rules@flight-rules"},{"id":"dash-heartbeats@dash","version":"1.0.0"}]`).Read(t.Context())

	want := []standards.BenchInfoV1PayloadPluginsElem{{ID: "dash-heartbeats@dash", Version: "1.0.0"}}
	if diff := cmp.Diff(want, got.Plugins); diff != "" {
		t.Errorf("Read() plugins (-want +got):\n%s", diff)
	}
}

func TestPluginReaderReadsTheActiveDashHooksInstall(t *testing.T) {
	data := t.TempDir()
	writeHooksInstall(t, filepath.Join(data, "installs", "1.4.2"), "1.4.2")
	if err := os.Symlink(filepath.Join(data, "installs", "1.4.2"), filepath.Join(data, "current")); err != nil {
		t.Fatal(err)
	}
	reader := readerPrinting(t, pluginListing)
	reader.DataDir = data

	if got := reader.Read(t.Context()).DashHooksVersion; got != "1.4.2" {
		t.Errorf("Read() dash-hooks version = %q, want 1.4.2", got)
	}
}

func TestPluginReaderFallsBackToTheInstallInTheDataDirectory(t *testing.T) {
	data := t.TempDir()
	writeHooksInstall(t, data, "1.3.0")
	reader := readerPrinting(t, pluginListing)
	reader.DataDir = data

	if got := reader.Read(t.Context()).DashHooksVersion; got != "1.3.0" {
		t.Errorf("Read() dash-hooks version = %q, want 1.3.0", got)
	}
}

func TestPluginReaderLeavesDashHooksOutWhenNoneIsInstalled(t *testing.T) {
	reader := readerPrinting(t, pluginListing)
	reader.DataDir = t.TempDir()

	if got := reader.Read(t.Context()).DashHooksVersion; got != "" {
		t.Errorf("Read() dash-hooks version = %q, want none", got)
	}
}

func TestResolvePluginDataDirPrefersTheDirectoryClaudeCodeGaveTheHooks(t *testing.T) {
	tests := []struct {
		name string
		env  map[string]string
		want string
	}{
		{"plugin data", map[string]string{"CLAUDE_PLUGIN_DATA": "/data/x", "CLAUDE_CONFIG_DIR": "/cfg"}, "/data/x"},
		{"config dir", map[string]string{"CLAUDE_CONFIG_DIR": "/cfg"}, "/cfg/plugins/data/dash-heartbeats-dash"},
		{"home", nil, "/home/me/.claude/plugins/data/dash-heartbeats-dash"},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			if got := harness.ResolvePluginDataDir(func(key string) string { return test.env[key] }, "/home/me"); got != test.want {
				t.Errorf("ResolvePluginDataDir() = %q, want %q", got, test.want)
			}
		})
	}
}

func TestPluginReaderKeepsThePluginsItLastReadWhenClaudeThenFails(t *testing.T) {
	dir := t.TempDir()
	writeProgram(t, dir, "claude", "[ \"$1 $2 $3\" = \"plugin list --json\" ] && printf '%s\\n' '"+pluginListing+"'")
	reader := &harness.PluginReader{Runner: harness.ExecRunner{Dirs: []string{dir}}}
	first := reader.Read(t.Context()).Plugins
	if len(first) != 2 {
		t.Fatalf("first Read() plugins = %v, want two", first)
	}

	writeProgram(t, dir, "claude", "exit 3")

	if diff := cmp.Diff(first, reader.Read(t.Context()).Plugins); diff != "" {
		t.Errorf("Read() plugins after a failure (-want +got):\n%s", diff)
	}
}

func TestPluginListerAnswersTheEnabledPluginsOfAFolder(t *testing.T) {
	work := t.TempDir()
	if err := os.WriteFile(filepath.Join(work, "listing.json"), []byte(`[
	  {"id":"b@market","enabled":true},
	  {"id":"off@market","enabled":false},
	  {"id":"a@market","enabled":true},
	  {"id":"b@market","enabled":true,"scope":"project"}
	]`), 0o600); err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	writeProgram(t, dir, "claude", "[ \"$1 $2 $3\" = \"plugin list --json\" ] && /bin/cat listing.json")

	got, err := harness.PluginLister{}.Enabled(t.Context(), filepath.Join(dir, "claude"), work, nil)
	if err != nil {
		t.Fatalf("Enabled() failed: %v", err)
	}
	if diff := cmp.Diff([]string{"a@market", "b@market"}, got); diff != "" {
		t.Errorf("Enabled() (-want +got):\n%s", diff)
	}
}
