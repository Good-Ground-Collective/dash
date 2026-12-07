//go:build !darwin && !linux

package selfupdate

import (
	"context"
	"errors"
	"os"
)

func withFloorLock(ctx context.Context, executable string, work func(*os.File) error) error {
	return errors.New("protected updates are unsupported on this operating system")
}

func openFloorFile(ctx context.Context, path string, create bool) (*os.File, error) {
	return nil, errors.New("protected updates are unsupported on this operating system")
}
