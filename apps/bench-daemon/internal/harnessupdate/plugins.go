package harnessupdate

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/selfupdate"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const (
	flightRulesPlugin = "flight-rules@flight-rules"
	flightRulesScript = "bin/flight-rules.mjs"
	listedBytes       = 4 << 20
)

// pluginSteps are the Claude Code commands the claude-plugins action runs, in
// order, each directly with no shell.
func pluginSteps() []Command {
	return []Command{
		{Program: "claude", Args: []string{"plugin", "marketplace", "update", "flight-rules"}},
		{Program: "claude", Args: []string{"plugin", "marketplace", "update", "dash"}},
		{Program: "claude", Args: []string{"plugin", "update", flightRulesPlugin}},
		{Program: "claude", Args: []string{"plugin", "update", "dash-heartbeats@dash"}},
	}
}

type installedPlugin struct {
	ID          string `json:"id"`
	Version     string `json:"version"`
	InstallPath string `json:"installPath"`
}

func (u *Updater) updatePlugins(ctx context.Context) ending {
	var printed []string
	for _, step := range pluginSteps() {
		u.say("updating Claude Code plugins: %s %v", step.Program, step.Args)
		finished := runCommand(ctx, u.Runner, step, u.runTimeout())
		if ctx.Err() != nil {
			return ending{}
		}
		if finished.ExitStatus == nil || *finished.ExitStatus != 0 {
			stopped := outcome(finished, "")
			stopped.tail = failedAt(step.Program+" "+strings.Join(step.Args, " "), stopped.tail)
			return stopped
		}
		printed = append(printed, finished.Output)
	}

	plugin, err := u.newestFlightRules(ctx)
	if err != nil {
		return failed(failedAt("claude plugin list --json", err.Error()))
	}
	linked, err := u.linkFlightRules(plugin)
	if err != nil {
		return failed(failedAt("re-point flight-rules", err.Error()))
	}

	printed = append(printed, "Linked "+linked)
	zero := 0
	return ending{
		outcome: standards.BenchCommandResultV2PayloadOutcomeUpdated,
		status:  &zero,
		tail:    strings.Join(printed, "\n"),
		version: plugin.Version,
	}
}

// failedAt puts the failing step after the output, because Tail keeps the end
// of long output and would cut off a step named before it.
func failedAt(step, output string) string {
	return fmt.Sprintf("%s\nFailed at step %q.", output, step)
}

func (u *Updater) newestFlightRules(ctx context.Context) (installedPlugin, error) {
	list := Command{Program: "claude", Args: []string{"plugin", "list", "--json"}}
	finished := runKeeping(ctx, u.Runner, list, u.runTimeout(), listedBytes)
	if finished.ExitStatus == nil || *finished.ExitStatus != 0 {
		return installedPlugin{}, fmt.Errorf("%s%s", finished.Problem, finished.Output)
	}

	var plugins []installedPlugin
	if err := json.Unmarshal([]byte(finished.Output), &plugins); err != nil {
		return installedPlugin{}, fmt.Errorf("read the plugin list: %w", err)
	}
	return newestOf(plugins)
}

func newestOf(plugins []installedPlugin) (installedPlugin, error) {
	var newest installedPlugin
	var newestVersion selfupdate.Version
	found := false
	for _, plugin := range plugins {
		version, parsed := selfupdate.ParseVersion(plugin.Version)
		if plugin.ID != flightRulesPlugin || plugin.InstallPath == "" || !parsed {
			continue
		}
		if !found || version.Compare(newestVersion) > 0 {
			newest, newestVersion, found = plugin, version, true
		}
	}
	if !found {
		return installedPlugin{}, errors.New(flightRulesPlugin + " is not in the plugin list")
	}
	return newest, nil
}

func (u *Updater) linkFlightRules(plugin installedPlugin) (string, error) {
	target := filepath.Join(plugin.InstallPath, filepath.FromSlash(flightRulesScript))
	if info, err := os.Stat(target); err != nil || !info.Mode().IsRegular() {
		return "", fmt.Errorf("%s has no %s", plugin.InstallPath, flightRulesScript)
	}

	link := filepath.Join(u.Home, ".local", "bin", "flight-rules")
	if err := os.MkdirAll(filepath.Dir(link), 0o755); err != nil {
		return "", fmt.Errorf("create %s: %w", filepath.Dir(link), err)
	}
	if info, err := os.Lstat(link); err == nil && info.Mode()&os.ModeSymlink == 0 {
		return "", fmt.Errorf("%s is a file, not a link, so it was left alone", link)
	}

	temporary := fmt.Sprintf("%s.new-%d", link, os.Getpid())
	_ = os.Remove(temporary)
	if err := os.Symlink(target, temporary); err != nil {
		return "", fmt.Errorf("link %s: %w", temporary, err)
	}
	if err := os.Rename(temporary, link); err != nil {
		_ = os.Remove(temporary)
		return "", fmt.Errorf("replace %s: %w", link, err)
	}
	return link + " -> " + target, nil
}
