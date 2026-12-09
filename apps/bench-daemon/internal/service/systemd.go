package service

import (
	"bytes"
	"fmt"
	"path/filepath"
	"strings"
	"text/template"
)

const systemdUnitName = "bench-daemon.service"

var systemdTemplate = template.Must(template.New("systemd").Parse(`[Unit]
Description=Dash bench daemon
Documentation=https://github.com/Good-Ground-Collective/dash/tree/main/apps/bench-daemon

[Service]
Environment={{.ManagedVariable}}=1
ExecStart={{.ExecStart}}
Restart=always
RestartSec=10

[Install]
WantedBy=default.target
`))

var systemdQuoter = strings.NewReplacer(`\`, `\\`, `"`, `\"`, `%`, `%%`, `$`, `$$`)

// Systemd runs the daemon as a systemd user unit that starts at boot, because
// lingering is enabled for the user, is restarted if it exits, and writes to
// the user journal.
type Systemd struct {
	Environment
}

// Mode is "systemd".
func (s Systemd) Mode() string { return "systemd" }

// RequiresRoot is false: a user unit is the user's own.
func (s Systemd) RequiresRoot() bool { return false }

// Ownership says nothing needs handing to the user: a user unit writes only
// files the user already owns.
func (s Systemd) Ownership() (Ownership, bool) { return Ownership{}, false }

// UnitPath is the user unit file.
func (s Systemd) UnitPath() string {
	return filepath.Join(s.ConfigDir, "systemd", "user", systemdUnitName)
}

// Render is the user unit file.
func (s Systemd) Render() ([]byte, error) {
	var unit bytes.Buffer
	data := struct{ ExecStart, ManagedVariable string }{`"` + systemdQuoter.Replace(s.Executable) + `" run`, ManagedVariable}
	if err := systemdTemplate.Execute(&unit, data); err != nil {
		return nil, fmt.Errorf("render systemd unit: %w", err)
	}
	return unit.Bytes(), nil
}

// Directories is the user unit directory; the journal needs none.
func (s Systemd) Directories() []string {
	return []string{filepath.Dir(s.UnitPath())}
}

// PrepareCommands enable lingering, which lets the user's systemd instance
// start at boot instead of at login.
func (s Systemd) PrepareCommands() []Command {
	return []Command{{Name: "loginctl", Args: []string{"enable-linger", s.Username}}}
}

// StartCommands reload the user manager, enable the unit for boot and start
// it.
func (s Systemd) StartCommands() []Command {
	return []Command{
		{Name: "systemctl", Args: []string{"--user", "daemon-reload"}},
		{Name: "systemctl", Args: []string{"--user", "enable", systemdUnitName}},
		{Name: "systemctl", Args: []string{"--user", "restart", systemdUnitName}},
	}
}

// LoadCheck is false: systemctl finishes stopping a unit before it returns.
func (s Systemd) LoadCheck() (LoadCheck, bool) { return LoadCheck{}, false }

// SessionCheck is false: systemd's user manager is reachable from any
// session.
func (s Systemd) SessionCheck() (SessionCheck, bool) { return SessionCheck{}, false }

// RunningCheck asks systemd whether the unit is active.
func (s Systemd) RunningCheck() Command {
	return Command{Name: "systemctl", Args: []string{"--user", "is-active", systemdUnitName}}
}

// IsRunning is true when is-active succeeds, which it does only for an active
// unit.
func (s Systemd) IsRunning(_ []byte, err error) bool { return err == nil }

// StopCommands stop the unit and disable it.
func (s Systemd) StopCommands() []Command {
	return []Command{{Name: "systemctl", Args: []string{"--user", "disable", "--now", systemdUnitName}}}
}

// AfterRemoveCommands reload the user manager so it forgets the unit.
func (s Systemd) AfterRemoveCommands() []Command {
	return []Command{{Name: "systemctl", Args: []string{"--user", "daemon-reload"}}}
}

// Leftovers is the unit file.
func (s Systemd) Leftovers() []string {
	return []string{s.UnitPath()}
}

// LogLocation is the user journal.
func (s Systemd) LogLocation() string {
	return "the user journal; read it with `journalctl --user -u " + systemdUnitName + "`"
}

// UninstallNote says lingering stays on, because other user services may rely
// on it.
func (s Systemd) UninstallNote() string {
	disable := Command{Name: "loginctl", Args: []string{"disable-linger", s.Username}}
	return "Lingering is still enabled for " + s.Username + ", since other services may rely on it. To turn it off, run: " + disable.String()
}
