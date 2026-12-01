package heartbeats

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

// ServiceMarker is the file `bench-daemon install` writes in the hooks' state
// directory and `uninstall` removes. While it names a service file that
// exists, the hooks start no relay and a running one stops, so the daemon is
// the only sender on the bench even while it is stopped, and heartbeats wait
// in the outbox for it.
func (d Dir) ServiceMarker() string { return filepath.Join(d.Root, "bench-daemon.json") }

// RelayTakeover is the request the daemon writes beside relay.pid while it
// waits for another sender to hand the claim over. It holds the daemon's
// process ID, and the hooks' relay stops at its next poll.
func (d Dir) RelayTakeover() string { return filepath.Join(d.Root, "relay.takeover") }

// MarkServiceInstalled records that the service whose file is at unitPath is
// installed, so the hooks leave sending to the daemon.
func (d Dir) MarkServiceInstalled(unitPath string) error {
	raw, err := json.Marshal(struct {
		ServiceUnit string `json:"serviceUnit"`
	}{ServiceUnit: unitPath})
	if err != nil {
		return fmt.Errorf("encode service marker: %w", err)
	}
	return writeFileAtomically(d.ServiceMarker(), raw)
}

// ClearServiceMarker removes the marker, so the hooks' relay sends again. It
// is not an error for the marker to be missing.
func (d Dir) ClearServiceMarker() error {
	if err := os.Remove(d.ServiceMarker()); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return fmt.Errorf("remove service marker: %w", err)
	}
	return nil
}

func (d Dir) requestTakeover() error {
	return writeFileAtomically(d.RelayTakeover(), []byte(strconv.Itoa(os.Getpid())))
}

// withdrawTakeover removes the takeover request if it is this process's.
func (d Dir) withdrawTakeover() {
	raw, err := os.ReadFile(d.RelayTakeover())
	if err != nil || strings.TrimSpace(string(raw)) != strconv.Itoa(os.Getpid()) {
		return
	}
	_ = os.Remove(d.RelayTakeover())
}

func writeFileAtomically(target string, content []byte) error {
	if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
		return fmt.Errorf("create %s: %w", filepath.Dir(target), err)
	}
	temporary := target + "." + strconv.Itoa(os.Getpid()) + ".tmp"
	if err := os.WriteFile(temporary, content, 0o644); err != nil {
		return fmt.Errorf("write %s: %w", target, err)
	}
	if err := os.Rename(temporary, target); err != nil {
		return fmt.Errorf("save %s: %w", target, err)
	}
	return nil
}
