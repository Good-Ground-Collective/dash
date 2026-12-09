package service

import (
	"bytes"
	"encoding/xml"
	"fmt"
	"path/filepath"
	"regexp"
	"strconv"
	"text/template"
)

const (
	launchdLabel = "com.good-ground-collective.dash.bench-daemon"

	// launchdGraphicalSession is the name launchctl managername gives the
	// user's GUI session, the only one launchd lets bootstrap a user agent.
	launchdGraphicalSession = "Aqua"
)

var (
	launchdRunningState = regexp.MustCompile(`(?m)^\s*state = running\s*$`)
	launchdPID          = regexp.MustCompile(`(?m)^\s*pid = [0-9]+\s*$`)
)

func escapeXML(text string) (string, error) {
	var escaped bytes.Buffer
	if err := xml.EscapeText(&escaped, []byte(text)); err != nil {
		return "", err
	}
	return escaped.String(), nil
}

var launchdTemplate = template.Must(template.New("launchd").Funcs(template.FuncMap{
	"xml": escapeXML,
}).Parse(`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>Label</key>
	<string>{{.Label}}</string>
	<key>ProgramArguments</key>
	<array>
		<string>{{xml .Executable}}</string>
		<string>run</string>
	</array>
	<key>EnvironmentVariables</key>
	<dict>
		<key>{{.ManagedVariable}}</key>
		<string>1</string>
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

// Launchd runs the daemon as a launchd user agent: it starts at login, is
// restarted if it exits, and writes to a log file under ~/Library/Logs.
type Launchd struct {
	Environment
}

// Mode is "agent".
func (l Launchd) Mode() string { return "agent" }

// RequiresRoot is false: a user agent is the user's own.
func (l Launchd) RequiresRoot() bool { return false }

// Ownership names the files and directories a user agent installed by root,
// as `sudo bench-daemon install` does to leave a headless install, must hand
// to the user: root creates them, and the user's own later install could not
// rewrite them. Run by the user, install hands nothing over.
func (l Launchd) Ownership() (Ownership, bool) {
	uid, uidErr := strconv.Atoi(l.UID)
	gid, gidErr := strconv.Atoi(l.GID)
	if uidErr != nil || gidErr != nil {
		return Ownership{}, false
	}
	return Ownership{UID: uid, GID: gid, Paths: []string{filepath.Dir(l.UnitPath()), l.UnitPath(), l.logDirectory(), l.logPath()}}, true
}

// UnitPath is the user agent's property list.
func (l Launchd) UnitPath() string {
	return filepath.Join(l.Home, "Library", "LaunchAgents", launchdLabel+".plist")
}

func (l Launchd) logDirectory() string {
	return filepath.Join(l.Home, "Library", "Logs", "bench-daemon")
}

func (l Launchd) logPath() string {
	return filepath.Join(l.logDirectory(), "bench-daemon.log")
}

func (l Launchd) domain() string {
	return "gui/" + l.UID
}

// Render is the user agent's property list.
func (l Launchd) Render() ([]byte, error) {
	var plist bytes.Buffer
	data := struct {
		Label           string
		Executable      string
		LogPath         string
		ManagedVariable string
	}{launchdLabel, l.Executable, l.logPath(), ManagedVariable}
	if err := launchdTemplate.Execute(&plist, data); err != nil {
		return nil, fmt.Errorf("render launchd plist: %w", err)
	}
	return plist.Bytes(), nil
}

// Directories are the LaunchAgents and log directories.
func (l Launchd) Directories() []string {
	return []string{filepath.Dir(l.UnitPath()), l.logDirectory()}
}

// PrepareCommands is empty: a user agent needs nothing before it starts.
func (l Launchd) PrepareCommands() []Command { return nil }

// StartCommands load the user agent into the user's GUI session, which starts
// it.
func (l Launchd) StartCommands() []Command {
	return []Command{{Name: "launchctl", Args: []string{"bootstrap", l.domain(), l.UnitPath()}}}
}

// LoadCheck prints the user agent, which launchd refuses once the agent is
// gone. bootout returns before launchd has finished tearing the agent down.
func (l Launchd) LoadCheck() (LoadCheck, bool) {
	return LoadCheck{
		Name:    launchdLabel,
		Command: Command{Name: "launchctl", Args: []string{"print", l.domain() + "/" + launchdLabel}},
	}, true
}

// SessionCheck asks launchd for the session name; only the GUI session,
// Aqua, may bootstrap a user agent, and root may bootstrap into its domain.
// Its Restart is kickstart -k, which kills and restarts the loaded agent
// inside its domain and works from any of the user's sessions.
func (l Launchd) SessionCheck() (SessionCheck, bool) {
	start := l.StartCommands()[0]
	return SessionCheck{
		Command:   Command{Name: "launchctl", Args: []string{"managername"}},
		Want:      launchdGraphicalSession,
		Where:     "a Terminal in the Mac's GUI session",
		RootStart: Command{Name: "sudo", Args: append([]string{start.Name}, start.Args...)},
		Restart:   []Command{{Name: "launchctl", Args: []string{"kickstart", "-k", l.domain() + "/" + launchdLabel}}},
	}, true
}

// RunningCheck prints the agent, whose output says whether it runs.
func (l Launchd) RunningCheck() Command {
	return Command{Name: "launchctl", Args: []string{"print", l.domain() + "/" + launchdLabel}}
}

// IsRunning needs both state = running and a pid: print also succeeds for a
// loaded agent that has exited and waits to restart.
func (l Launchd) IsRunning(output []byte, err error) bool {
	return err == nil && launchdRunningState.Match(output) && launchdPID.Match(output)
}

// StopCommands unload the user agent, which stops it.
func (l Launchd) StopCommands() []Command {
	return []Command{{Name: "launchctl", Args: []string{"bootout", l.domain() + "/" + launchdLabel}}}
}

// AfterRemoveCommands is empty: launchd needs no reload.
func (l Launchd) AfterRemoveCommands() []Command { return nil }

// Leftovers are the property list and the log directory.
func (l Launchd) Leftovers() []string {
	return []string{l.UnitPath(), l.logDirectory()}
}

// LogLocation is the log file.
func (l Launchd) LogLocation() string {
	return l.logPath()
}

// UninstallNote is empty: uninstall removes everything install created.
func (l Launchd) UninstallNote() string { return "" }
