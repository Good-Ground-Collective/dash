package heartbeats

import (
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"time"
)

const maxRelayLogBytes = 1024 * 1024

// WriteRelayLog appends a line to relay.log, the file the hooks' relay writes
// the heartbeats it passes over to, and moves the log to relay.log.1 once it
// passes 1 MB. Writing never fails the caller: the log is where problems go
// when there is nowhere else to report them.
func (d Dir) WriteRelayLog(now time.Time, format string, args ...any) {
	path := d.RelayLog()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return
	}
	if info, err := os.Stat(path); err == nil && info.Size() > maxRelayLogBytes {
		if err := os.Rename(path, path+".1"); err != nil {
			return
		}
	}

	file, err := os.OpenFile(path, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644)
	if err != nil {
		return
	}
	defer func() { _ = file.Close() }()

	_, _ = fmt.Fprintf(file, "%s relay pid=%s bench-daemon: %s\n",
		now.UTC().Format("2006-01-02T15:04:05.000Z"), strconv.Itoa(os.Getpid()), fmt.Sprintf(format, args...))
}
