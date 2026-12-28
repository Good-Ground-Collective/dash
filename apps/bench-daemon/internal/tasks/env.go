package tasks

import "context"

// Environment is what a runner needs from the bench's toolchain and state
// folders.
type Environment struct {
	// ClaudePath is the absolute path of the claude program.
	ClaudePath string

	// ToolDirs are the directories of Node, claude and git, which go first on
	// the runner's PATH.
	ToolDirs []string

	// FlightRulesPath is the absolute path of the flight-rules program, which
	// only a mission needs. Empty means the bench has none.
	FlightRulesPath string

	// AgenticStateDir is the session mailbox root.
	AgenticStateDir string

	// DashStateDir is the hooks state root.
	DashStateDir string

	// Boxed says the run works in a container. The daemon sets it, from the mark
	// of the run's state.
	Boxed bool
}

// EnvSource answers whether the bench can run a task now, and with what.
type EnvSource interface {
	// Environment answers the environment for a runner, or an error saying what
	// the bench lacks. The state folders are answered even with an error, and so
	// are the directories of the tools that were found.
	Environment(ctx context.Context) (Environment, error)
}
