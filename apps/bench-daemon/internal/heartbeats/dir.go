// Package heartbeats carries the agents' heartbeats from the outbox the dash
// hooks write on a bench to Mission Control. It keeps the same files and
// follows the same rules as the hooks' own relay, so either can take over from
// the other without a heartbeat being lost or sent twice.
package heartbeats

import (
	"path/filepath"
	"strings"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/files"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/runscope"
)

// Dir is the directory the hooks keep their state in.
type Dir struct {
	Root string

	// Files reads and writes what is under Root. Nil means files.Host.
	Files files.FS

	// Gate says which of a task run's outbox files and lines are taken. Nil
	// takes them all.
	Gate *runscope.Gate
}

func (d Dir) files() files.FS { return files.Or(d.Files) }

// ResolveDir finds the hooks' state directory the way the hooks do: the
// absolute DASH_STATE_DIR, else dash inside the absolute XDG_STATE_HOME, else
// dash in .local/state under home. getenv reads the environment, and a
// relative value is ignored.
func ResolveDir(getenv func(string) string, home string) Dir {
	if override := getenv("DASH_STATE_DIR"); strings.HasPrefix(override, "/") {
		return Dir{Root: override}
	}
	if stateHome := getenv("XDG_STATE_HOME"); strings.HasPrefix(stateHome, "/") {
		return Dir{Root: filepath.Join(stateHome, "dash")}
	}
	return Dir{Root: filepath.Join(home, ".local", "state", "dash")}
}

// ResolveConfigDir finds the directory the hooks and the daemon keep their
// configuration in: dash inside the absolute XDG_CONFIG_HOME, else inside
// .config under home. A relative XDG_CONFIG_HOME is ignored.
func ResolveConfigDir(getenv func(string) string, home string) string {
	if configHome := getenv("XDG_CONFIG_HOME"); strings.HasPrefix(configHome, "/") {
		return filepath.Join(configHome, "dash")
	}
	return filepath.Join(home, ".config", "dash")
}

// ResolveHooksConfigPath finds hooks.json in the configuration directory.
func ResolveHooksConfigPath(getenv func(string) string, home string) string {
	return filepath.Join(ResolveConfigDir(getenv, home), "hooks.json")
}

// Outbox holds one JSONL file per session, appended to by the hooks.
func (d Dir) Outbox() string { return filepath.Join(d.Root, "outbox") }

// Sessions holds each session's counter and the locks the hooks append under.
func (d Dir) Sessions() string { return filepath.Join(d.Root, "sessions") }

// Cursors holds one file per session recording how much of its outbox Mission
// Control has acknowledged.
func (d Dir) Cursors() string { return filepath.Join(d.Root, "relay") }

// RelayPID holds the process ID of whichever process is sending the outbox.
func (d Dir) RelayPID() string { return filepath.Join(d.Root, "relay.pid") }

// RelayLog is where problems with individual heartbeats are written.
func (d Dir) RelayLog() string { return filepath.Join(d.Root, "relay.log") }

// AwayCache holds the owner's "I'm away" flag as Mission Control last reported
// it, for the hooks to read without asking. The Node relay writes the same file.
func (d Dir) AwayCache() string { return filepath.Join(d.Root, "away.json") }

// OpenQuestions holds the questions delivered to Mission Control whose answer
// is not yet written or acknowledged. The Node relay keeps the same file.
func (d Dir) OpenQuestions() string { return filepath.Join(d.Root, "relay-open-questions.json") }

// Missions holds one file per session naming the mission scope it runs, which
// the hooks write and a forwarder reads to know what to report on.
func (d Dir) Missions() string { return filepath.Join(d.Root, "missions") }

// MissionMemory holds one file per running mission with the copy of its notes
// that agents on this bench read. Its presence marks a bench with a daemon.
func (d Dir) MissionMemory() string { return filepath.Join(d.Root, "mission-memory") }

func (d Dir) outboxFile(stem string) string {
	return filepath.Join(d.Outbox(), stem+".jsonl")
}

func (d Dir) sessionState(stem string) string {
	return filepath.Join(d.Sessions(), stem+".json")
}

func (d Dir) sessionLock(stem string) string {
	return d.sessionState(stem) + ".lock"
}

func (d Dir) cursorFile(stem string) string {
	return filepath.Join(d.Cursors(), stem+".json")
}
