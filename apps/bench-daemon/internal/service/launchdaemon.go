package service

import (
	"bytes"
	"fmt"
	"path/filepath"
	"strconv"
	"text/template"
)

const launchDaemonDirectory = "/Library/LaunchDaemons"

var launchDaemonTemplate = template.Must(template.New("launchdaemon").Funcs(template.FuncMap{
	"xml": escapeXML,
}).Parse(`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>Label</key>
	<string>{{.Label}}</string>
	<key>UserName</key>
	<string>{{xml .Username}}</string>
	<key>ProgramArguments</key>
	<array>
		<string>{{xml .Executable}}</string>
		<string>run</string>
	</array>
	<key>EnvironmentVariables</key>
	<dict>
		<key>{{.ManagedVariable}}</key>
		<string>1</string>
		<key>HOME</key>
		<string>{{xml .Home}}</string>
		<key>PATH</key>
		<string>{{xml .Path}}</string>
	</dict>
	<key>RunAtLoad</key>
	<true/>
	<key>KeepAlive</key>
	<true/>
	<key>ThrottleInterval</key>
	<integer>10</integer>
	<key>StandardOutPath</key>
	<string>{{xml .LogPath}}</string>
	<key>StandardErrorPath</key>
	<string>{{xml .LogPath}}</string>
</dict>
</plist>
`))

// LaunchDaemon runs the daemon as a launchd system daemon that runs as the
// bench's user: it starts at boot with nobody logged in, is restarted if it
// exits, and writes to the same log file under the user's ~/Library/Logs as
// the user agent does. Only root can install or remove it.
type LaunchDaemon struct {
	Environment

	// UnitDirectory is where the property list goes. Empty means
	// /Library/LaunchDaemons, the only place launchd reads daemons from.
	UnitDirectory string
}

func (l LaunchDaemon) unitDirectory() string {
	if l.UnitDirectory == "" {
		return launchDaemonDirectory
	}
	return l.UnitDirectory
}

func (l LaunchDaemon) agent() Launchd { return Launchd{Environment: l.Environment} }

func (l LaunchDaemon) target() string { return "system/" + launchdLabel }

// Mode is "headless".
func (l LaunchDaemon) Mode() string { return "headless" }

// RequiresRoot is true: only root can load a job into the system domain.
func (l LaunchDaemon) RequiresRoot() bool { return true }

// Ownership hands the user the log directory root creates, so the user agent
// can write its log there later.
func (l LaunchDaemon) Ownership() (Ownership, bool) {
	uid, uidErr := strconv.Atoi(l.UID)
	gid, gidErr := strconv.Atoi(l.GID)
	if uidErr != nil || gidErr != nil {
		return Ownership{}, false
	}
	logs := l.agent().logDirectory()
	return Ownership{UID: uid, GID: gid, Paths: []string{logs, l.agent().logPath()}}, true
}

// UnitPath is the daemon's property list in /Library/LaunchDaemons.
func (l LaunchDaemon) UnitPath() string {
	return filepath.Join(l.unitDirectory(), launchdLabel+".plist")
}

// Render is the daemon's property list. It refuses to run the daemon as root.
func (l LaunchDaemon) Render() ([]byte, error) {
	if l.Username == "" || l.Username == "root" {
		return nil, ErrHeadlessAsRoot
	}

	var plist bytes.Buffer
	data := struct {
		Label           string
		Username        string
		Executable      string
		Home            string
		Path            string
		LogPath         string
		ManagedVariable string
	}{launchdLabel, l.Username, l.Executable, l.Home, l.searchPath(), l.agent().logPath(), ManagedVariable}
	if err := launchDaemonTemplate.Execute(&plist, data); err != nil {
		return nil, fmt.Errorf("render launchd plist: %w", err)
	}
	return plist.Bytes(), nil
}

// searchPath is the PATH the daemon and the missions it starts get, since a
// LaunchDaemon starts with almost none: the user's own install directory
// first, then the usual tool directories.
func (l LaunchDaemon) searchPath() string {
	return filepath.Join(l.Home, ".local", "bin") + ":/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
}

// Directories are the daemon property list's directory and the user's log directory.
func (l LaunchDaemon) Directories() []string {
	return []string{l.unitDirectory(), l.agent().logDirectory()}
}

// PrepareCommands is empty: a daemon needs nothing before it starts.
func (l LaunchDaemon) PrepareCommands() []Command { return nil }

// StartCommands load the daemon into the system domain, which starts it from
// any session, including an SSH one.
func (l LaunchDaemon) StartCommands() []Command {
	return []Command{{Name: "launchctl", Args: []string{"bootstrap", "system", l.UnitPath()}}}
}

// LoadCheck prints the daemon, which launchd refuses once it is gone.
func (l LaunchDaemon) LoadCheck() (LoadCheck, bool) {
	return LoadCheck{
		Name:    launchdLabel,
		Command: Command{Name: "launchctl", Args: []string{"print", l.target()}},
	}, true
}

// SessionCheck is false: the system domain loads a daemon from any session.
func (l LaunchDaemon) SessionCheck() (SessionCheck, bool) { return SessionCheck{}, false }

// RunningCheck prints the daemon, whose output says whether it runs.
func (l LaunchDaemon) RunningCheck() Command {
	return Command{Name: "launchctl", Args: []string{"print", l.target()}}
}

// IsRunning needs both state = running and a pid, as for the user agent.
func (l LaunchDaemon) IsRunning(output []byte, err error) bool {
	return l.agent().IsRunning(output, err)
}

// StopCommands unload the daemon, which stops it.
func (l LaunchDaemon) StopCommands() []Command {
	return []Command{{Name: "launchctl", Args: []string{"bootout", l.target()}}}
}

// AfterRemoveCommands is empty: launchd needs no reload.
func (l LaunchDaemon) AfterRemoveCommands() []Command { return nil }

// Leftovers are the property list and the log directory.
func (l LaunchDaemon) Leftovers() []string {
	return []string{l.UnitPath(), l.agent().logDirectory()}
}

// LogLocation is the log file.
func (l LaunchDaemon) LogLocation() string { return l.agent().logPath() }

// UninstallNote is empty: uninstall removes everything install created.
func (l LaunchDaemon) UninstallNote() string { return "" }
