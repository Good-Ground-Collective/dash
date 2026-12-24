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

	// AgenticStateDir is the session mailbox root.
	AgenticStateDir string

	// DashStateDir is the hooks state root.
	DashStateDir string
}

// EnvSource answers whether the bench can run a task now, and with what.
type EnvSource interface {
	// Environment answers the environment for a runner, or an error saying what
	// the bench lacks. The state folders are answered even with an error.
	Environment(ctx context.Context) (Environment, error)
}
