package tasks

import (
	"errors"
	"fmt"
	"os"
	"strconv"
	"strings"
)

const startTimeField = 19

// processStart answers when the process with the pid started, in clock ticks
// after the system booted, which no other process holding the pid shares.
func processStart(pid int) (string, error) {
	content, err := os.ReadFile("/proc/" + strconv.Itoa(pid) + "/stat")
	if errors.Is(err, os.ErrNotExist) {
		return "", errNoProcess
	}
	if err != nil {
		return "", err
	}

	text := string(content)
	nameEnd := strings.LastIndex(text, ") ")
	if nameEnd < 0 {
		return "", fmt.Errorf("read the stat of process %d: no command name", pid)
	}
	fields := strings.Fields(text[nameEnd+2:])
	if len(fields) <= startTimeField {
		return "", fmt.Errorf("read the stat of process %d: too few fields", pid)
	}
	return fields[startTimeField], nil
}
