//go:build !linux && !darwin

package tasks

import "errors"

// processStart answers that this system gives no way to tell when a process
// started, so no runner is recorded and none is stopped after a restart.
func processStart(int) (string, error) { return "", errors.ErrUnsupported }
