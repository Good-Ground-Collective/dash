package harness

import (
	"cmp"
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"

	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// HeartbeatsPlugin is the plugin Dash follows a run by.
const HeartbeatsPlugin = "dash-heartbeats@dash"

const (
	hooksPackagePath = "node_modules/@good-ground-collective/dash-hooks/package.json"
	pluginDataFolder = "dash-heartbeats-dash"
	listTimeout      = 20 * time.Second
)

var trackedPlugins = []string{"flight-rules@flight-rules", HeartbeatsPlugin}

// Tooling is what Dash tracks on a bench besides the daemon and the harnesses:
// the versions of its Claude Code plugins and of the dash-hooks package the
// dash-heartbeats plugin runs.
type Tooling struct {
	// Plugins are the tracked plugins that are installed, in the order Dash tracks them.
	// Nil when the plugin list could not be read.
	Plugins []standards.BenchInfoV1PayloadPluginsElem

	// DashHooksVersion is empty when no dash-hooks install is active or it could not be read.
	DashHooksVersion string
}

// PluginReader reads the installed plugin versions through the supported
// `claude plugin list --json` command, never from Claude Code's own files.
type PluginReader struct {
	// Runner runs the claude program.
	Runner ExecRunner

	// DataDir is the dash-heartbeats plugin's data directory, where its
	// dash-hooks installs live.
	DataDir string

	// Timeout bounds the claude command. Zero means twenty seconds.
	Timeout time.Duration

	mu       sync.Mutex
	lastRead []standards.BenchInfoV1PayloadPluginsElem
}

// ResolvePluginDataDir is the dash-heartbeats plugin's data directory: the one
// Claude Code gives its hooks in CLAUDE_PLUGIN_DATA, or else the place Claude
// Code keeps it under its configuration directory.
func ResolvePluginDataDir(getenv func(string) string, home string) string {
	if dir := getenv("CLAUDE_PLUGIN_DATA"); dir != "" {
		return dir
	}
	config := getenv("CLAUDE_CONFIG_DIR")
	if config == "" {
		config = filepath.Join(home, ".claude")
	}
	return filepath.Join(config, "plugins", "data", pluginDataFolder)
}

// Read answers the tracked plugins that are installed and the active dash-hooks
// version. A missing claude program or a failed command leaves the plugins out
// instead of failing, so the rest of the bench's description still goes out.
// After a failed command the plugins last read successfully are answered
// again, so a passing failure does not look like a change; they are left out
// only when no read has ever succeeded. Use a PluginReader by pointer.
func (p *PluginReader) Read(ctx context.Context) Tooling {
	return Tooling{Plugins: p.currentPlugins(ctx), DashHooksVersion: p.dashHooksVersion()}
}

func (p *PluginReader) currentPlugins(ctx context.Context) []standards.BenchInfoV1PayloadPluginsElem {
	plugins, ok := p.installedPlugins(ctx)

	p.mu.Lock()
	defer p.mu.Unlock()
	if ok {
		p.lastRead = plugins
	}
	return p.lastRead
}

type listedPlugin struct {
	ID             string `json:"id"`
	Version        string `json:"version"`
	Enabled        bool   `json:"enabled"`
	InstallPath    string `json:"installPath"`
	ReadFromFolder string `json:"readFromFolder"`
	// MCPServers stays undecoded, so that a server this daemon never starts
	// cannot make the listing unreadable.
	MCPServers json.RawMessage `json:"mcpServers"`
}

// PluginLister reads which plugins Claude Code has turned on.
type PluginLister struct {
	// Runner runs the claude program.
	Runner ExecRunner

	// DataDir is the dash-heartbeats plugin's data directory, which its MCP
	// servers are told of.
	DataDir string

	// Timeout bounds the claude command. Zero means twenty seconds.
	Timeout time.Duration
}

// Enabled answers the plugins the claude at claudePath has turned on for work
// in dir, whose project settings turn on plugins of their own, in the order of
// their ids. toolDirs go first on the PATH it runs with.
func (l PluginLister) Enabled(ctx context.Context, claudePath, dir string, toolDirs []string) ([]EnabledPlugin, error) {
	runner := l.Runner.WithDirs(toolDirs...)
	runner.Dir = dir
	listed, err := listPlugins(ctx, runner, claudePath, l.Timeout)
	if err != nil {
		return nil, err
	}

	var enabled []EnabledPlugin
	for _, plugin := range listed {
		if !plugin.Enabled {
			continue
		}
		turnedOn := EnabledPlugin{ID: plugin.ID}
		if plugin.ID == HeartbeatsPlugin {
			turnedOn.MCPServers, turnedOn.MCPServersErr = plugin.mcpServers(l.DataDir)
		}
		enabled = append(enabled, turnedOn)
	}
	slices.SortStableFunc(enabled, func(a, b EnabledPlugin) int { return strings.Compare(a.ID, b.ID) })
	return slices.CompactFunc(enabled, func(a, b EnabledPlugin) bool { return a.ID == b.ID }), nil
}

func listPlugins(ctx context.Context, runner ExecRunner, program string, timeout time.Duration) ([]listedPlugin, error) {
	running, cancel := context.WithTimeout(ctx, cmp.Or(timeout, listTimeout))
	defer cancel()

	printed, err := runner.Output(running, program, "plugin", "list", "--json")
	if err != nil {
		return nil, fmt.Errorf("list the plugins: %w", err)
	}

	var listed []listedPlugin
	if err := json.Unmarshal(printed, &listed); err != nil {
		return nil, fmt.Errorf("read the plugin list: %w", err)
	}
	return listed, nil
}

func (p *PluginReader) installedPlugins(ctx context.Context) ([]standards.BenchInfoV1PayloadPluginsElem, bool) {
	listed, err := listPlugins(ctx, p.Runner, "claude", p.Timeout)
	if err != nil {
		return nil, false
	}

	found := []standards.BenchInfoV1PayloadPluginsElem{}
	for _, id := range trackedPlugins {
		for _, plugin := range listed {
			if plugin.ID == id && readable(plugin.Version) {
				found = append(found, standards.BenchInfoV1PayloadPluginsElem{ID: id, Version: plugin.Version})
				break
			}
		}
	}
	return found, true
}

func (p *PluginReader) dashHooksVersion() string {
	if p.DataDir == "" {
		return ""
	}

	install := p.DataDir
	if _, err := os.Stat(filepath.Join(p.DataDir, "current", "node_modules")); err == nil {
		install = filepath.Join(p.DataDir, "current")
	}

	content, err := os.ReadFile(filepath.Join(install, filepath.FromSlash(hooksPackagePath)))
	if err != nil {
		return ""
	}

	var manifest listedPlugin
	if err := json.Unmarshal(content, &manifest); err != nil || !readable(manifest.Version) {
		return ""
	}
	return manifest.Version
}

func readable(version string) bool {
	return version != "" && len(version) <= maxVersion
}
