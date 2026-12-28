package sandbox

// What a boxed task's runner sees of this machine, each at its place in the
// container. Nothing else of this machine is mounted.
const (
	// TaskMount is where a container that runs a boxed task must mount the
	// task's folder. The clone there is made and saved at that path, and git
	// records it in what it keeps of the clone's worktrees, so a task that runs
	// elsewhere would have its worktrees taken for none of its own.
	TaskMount = "/workspace"
	// MailboxMount and HooksMount are the run's own two state folders.
	MailboxMount = "/run/dash/agentic"
	HooksMount   = "/run/dash/state"
	// TokenMount is the folder of the run's GitHub token. The folder is mounted
	// and not the file, since a refresh renames a new file into it.
	TokenMount = "/run/dash/token"
	// MissionMount holds a mission's flight-rules settings.
	MissionMount = "/run/dash/mission"
	// RunnerMount holds the daemon's runner program.
	RunnerMount = "/opt/dash/runner"
	// StoreMount is the pnpm store all boxed tasks of the bench share.
	StoreMount = "/opt/dash/pnpm-store"
)

// PluginsFolder holds one folder for each plugin the base image has. It is part
// of the image and not mounted.
const PluginsFolder = "/opt/dash/plugins"

// StoreVolume is the volume mounted at StoreMount.
const StoreVolume = "dash-pnpm-store"
