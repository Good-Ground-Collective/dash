package harness

import (
	"cmp"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
)

var (
	errNoPluginRoot    = errors.New("the plugin list names no folder for the plugin")
	errNoServerCommand = errors.New("the plugin list names no command for the server")
)

// EnabledPlugin is a plugin Claude Code has turned on.
type EnabledPlugin struct {
	ID string

	// MCPServers are the MCP servers of the heartbeats plugin, by the name the
	// plugin gives each. They are nil for every other plugin.
	MCPServers map[string]MCPServer

	// MCPServersErr says why the heartbeats plugin's servers cannot be started
	// from what Claude Code lists of them. Only a run that has to start them
	// itself is stopped by it.
	MCPServersErr error
}

// MCPServer is an MCP server of a plugin, ready to be started as a process by
// someone other than the plugin.
type MCPServer struct {
	Command    string            `json:"command"`
	Args       []string          `json:"args"`
	Env        map[string]string `json:"env"`
	AlwaysLoad bool              `json:"alwaysLoad,omitempty"`
}

// mcpServers are the plugin's MCP servers as Claude Code would start them: with
// the plugin's placeholders filled in and its two folders in the environment.
// Claude Code runs a plugin of a folder marketplace from that folder.
func (p listedPlugin) mcpServers(dataDir string) (map[string]MCPServer, error) {
	if len(p.MCPServers) == 0 {
		return map[string]MCPServer{}, nil
	}
	var declared map[string]MCPServer
	if err := json.Unmarshal(p.MCPServers, &declared); err != nil {
		return nil, fmt.Errorf("read the MCP servers of %s: %w", p.ID, err)
	}

	root := cmp.Or(p.ReadFromFolder, p.InstallPath)
	if len(declared) > 0 && root == "" {
		return nil, fmt.Errorf("start the MCP servers of %s: %w", p.ID, errNoPluginRoot)
	}
	filled := strings.NewReplacer("${CLAUDE_PLUGIN_ROOT}", root, "${CLAUDE_PLUGIN_DATA}", dataDir)

	servers := make(map[string]MCPServer, len(declared))
	for name, server := range declared {
		if server.Command == "" {
			return nil, fmt.Errorf("start the MCP server %s of %s: %w", name, p.ID, errNoServerCommand)
		}

		ready := MCPServer{
			Command:    filled.Replace(server.Command),
			Args:       make([]string, len(server.Args)),
			Env:        make(map[string]string, len(server.Env)+2),
			AlwaysLoad: server.AlwaysLoad,
		}
		for i, arg := range server.Args {
			ready.Args[i] = filled.Replace(arg)
		}
		for variable, value := range server.Env {
			ready.Env[variable] = filled.Replace(value)
		}
		ready.Env["CLAUDE_PLUGIN_ROOT"] = root
		ready.Env["CLAUDE_PLUGIN_DATA"] = dataDir
		servers[name] = ready
	}
	return servers, nil
}
