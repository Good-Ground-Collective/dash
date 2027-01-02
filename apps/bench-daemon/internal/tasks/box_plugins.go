package tasks

import (
	"path"
	"slices"
	"strings"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/harness"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
)

const (
	flightRulesPlugin = "flight-rules"

	heartbeatsFolder  = sandbox.PluginsFolder + "/dash-heartbeats"
	flightRulesFolder = sandbox.PluginsFolder + "/" + flightRulesPlugin
)

// startBoxed tells the runner it is in a container, and which of the image's
// plugin folders to load.
type startBoxed struct {
	PluginPaths []string `json:"pluginPaths"`
	// GitAuthor is who the run commits as where nothing in the container says.
	GitAuthor *GitAuthor `json:"gitAuthor,omitempty"`
}

// boxedPlugins answers the plugin folders of the run: always the one Dash
// follows it by, and flight-rules where the run may use it. A personal run
// may, a restricted one too, since it is the image's copy and holds no
// connector of the bench's. A mission and a run with a Jira login may too, and
// an agent's run does when the agent has it.
func boxedPlugins(identity *runIdentity, mission bool) *startBoxed {
	paths := []string{heartbeatsFolder}
	hasFlightRules := slices.ContainsFunc(identity.credentials.Plugins, func(id string) bool {
		name, _, _ := strings.Cut(id, "@")
		return name == flightRulesPlugin
	})
	if mission || identity.credentials.JiraLogin() != nil || identity.work == dash.WorkPersonal || hasFlightRules {
		paths = append(paths, flightRulesFolder)
	}
	return &startBoxed{PluginPaths: paths}
}

// boxedAgent is the start line's account of the agent in a box, which holds
// none of the bench's plugins, so there is none to turn off.
func boxedAgent(agentID string, credentials dash.RunCredentials) *startAgent {
	return &startAgent{
		ID:             agentID,
		Name:           credentials.Name,
		Persona:        credentials.Persona,
		EnablePlugins:  append([]string{}, credentials.Plugins...),
		DisablePlugins: []string{},
	}
}

// boxedRestriction loads the MCP server of the image's heartbeats plugin and no
// other.
func boxedRestriction() *startRestriction {
	const name = "dash"
	return &startRestriction{
		DisablePlugins: []string{},
		OnlyMCPServers: map[string]harness.MCPServer{heartbeatsServerPrefix + name: {
			Command: path.Join(heartbeatsFolder, "scripts", "dash-mcp.sh"),
			Args:    []string{},
			Env: map[string]string{
				"CLAUDE_PLUGIN_ROOT": heartbeatsFolder,
				"CLAUDE_PLUGIN_DATA": path.Join(boxClaudeConfig, "plugins", "data", "dash-heartbeats-inline"),
			},
			AlwaysLoad: true,
		}},
	}
}
