// Package harnessupdate updates the agent harnesses on a bench when Dash asks.
// Dash names a harness by its id and nothing more. What updating it runs comes
// from the fixed table in this package, chosen by how the harness was
// installed, and a harness that is not in the table is refused: no command
// line, argument, path or environment Dash sends is ever used.
package harnessupdate

import "strings"

// Install is how a harness was put on the bench, which decides what updates it.
type Install string

// The ways a harness can have been installed.
const (
	// OwnInstaller is the harness's native install, which updates itself.
	OwnInstaller Install = "its own installer"
	// NPM is a global npm package.
	NPM Install = "npm"
	// Homebrew is a Homebrew formula or cask.
	Homebrew Install = "Homebrew"
)

// Command is a program and its arguments, run directly and never through a shell.
type Command struct {
	Program string
	Args    []string
}

// Entry is a harness Dash may ask the daemon to update: the program that is the
// harness, so the daemon can see how it was installed, and the command that
// updates it for each way it can have been installed. A way not listed has no
// update.
type Entry struct {
	ID      string
	Program string
	Updates map[Install]Command
}

// Allowlist is every harness the daemon will update and how, compiled in.
func Allowlist() []Entry {
	return []Entry{
		{ID: "claude-code", Program: "claude", Updates: map[Install]Command{
			OwnInstaller: {Program: "claude", Args: []string{"update"}},
			NPM:          {Program: "npm", Args: []string{"install", "--global", "@anthropic-ai/claude-code@latest"}},
			Homebrew:     {Program: "brew", Args: []string{"upgrade", "claude-code"}},
		}},
		{ID: "codex", Program: "codex", Updates: map[Install]Command{
			NPM:      {Program: "npm", Args: []string{"install", "--global", "@openai/codex@latest"}},
			Homebrew: {Program: "brew", Args: []string{"upgrade", "codex"}},
		}},
		{ID: "gemini-cli", Program: "gemini", Updates: map[Install]Command{
			NPM:      {Program: "npm", Args: []string{"install", "--global", "@google/gemini-cli@latest"}},
			Homebrew: {Program: "brew", Args: []string{"upgrade", "gemini-cli"}},
		}},
		{ID: "opencode", Program: "opencode", Updates: map[Install]Command{
			OwnInstaller: {Program: "opencode", Args: []string{"upgrade"}},
			NPM:          {Program: "npm", Args: []string{"install", "--global", "opencode-ai@latest"}},
			Homebrew:     {Program: "brew", Args: []string{"upgrade", "opencode"}},
		}},
		{ID: "copilot-cli", Program: "copilot", Updates: map[Install]Command{
			NPM:      {Program: "npm", Args: []string{"install", "--global", "@github/copilot@latest"}},
			Homebrew: {Program: "brew", Args: []string{"upgrade", "copilot-cli"}},
		}},
	}
}

// Find answers the entry for a harness id, or false when the id is not in the
// allowlist.
func Find(id string) (Entry, bool) {
	for _, entry := range Allowlist() {
		if entry.ID == id {
			return entry, true
		}
	}
	return Entry{}, false
}

// InstallOf says how the harness whose program file is at resolvedPath was
// installed, from where the file really is: under a node_modules directory it
// came from npm, under a Homebrew Cellar or Caskroom it came from Homebrew, and
// anywhere else it is the harness's own install.
func InstallOf(resolvedPath string) Install {
	switch {
	case strings.Contains(resolvedPath, "/node_modules/"):
		return NPM
	case strings.Contains(resolvedPath, "/Cellar/"), strings.Contains(resolvedPath, "/Caskroom/"):
		return Homebrew
	default:
		return OwnInstaller
	}
}
