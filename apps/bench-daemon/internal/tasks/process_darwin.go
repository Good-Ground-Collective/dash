package tasks

import (
	"errors"
	"strconv"

	"golang.org/x/sys/unix"
)

// processStart answers when the process with the pid started, to the
// microsecond, which no other process holding the pid shares. A pid no process
// holds answers errNoProcess, though the system reports that as an I/O error.
func processStart(pid int) (string, error) {
	info, err := unix.SysctlKinfoProc("kern.proc.pid", pid)
	if errors.Is(err, unix.ENOENT) || errors.Is(err, unix.ESRCH) {
		return "", errNoProcess
	}
	if err != nil {
		if errors.Is(unix.Kill(pid, 0), unix.ESRCH) {
			return "", errNoProcess
		}
		return "", err
	}
	started := info.Proc.P_starttime
	return strconv.FormatInt(int64(started.Sec), 10) + "." + strconv.FormatInt(int64(started.Usec), 10), nil
}
