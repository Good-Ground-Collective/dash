// Package relaylock is the claim on sending a bench's heartbeats. The hooks
// start a relay only when no live process holds the claim, so the daemon holds
// it for as long as it runs and the relay stands down.
package relaylock

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/filelease"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/files"
)

// Lock is the claim recorded in the pid file at PIDPath. The file holds the
// holder's process ID; one naming a process that has exited, or written before
// the machine last booted, is no claim. Taking or releasing it happens under a
// short filelease.Lock beside it, so two claimants started at once can't both win.
type Lock struct {
	PIDPath string

	// Files is what Held reads the pid file through. Nil means files.Host.
	Files files.FS
}

// Acquire reports whether this process now holds the claim, and false when
// another live process does. A claim this process already holds is written
// again, which keeps the file's time after the machine's boot. It returns
// ctx's error if ctx is done while it waits for the guard.
func (l Lock) Acquire(ctx context.Context) (bool, error) {
	var acquired bool
	err := l.guard().Hold(ctx, func() error {
		holder, held := l.holder()
		if held && holder != os.Getpid() && isAlive(holder) {
			return nil
		}

		if err := os.MkdirAll(filepath.Dir(l.PIDPath), 0o755); err != nil {
			return fmt.Errorf("create state directory: %w", err)
		}
		temporary := l.PIDPath + "." + strconv.Itoa(os.Getpid()) + ".tmp"
		if err := os.WriteFile(temporary, []byte(strconv.Itoa(os.Getpid())), 0o644); err != nil {
			return fmt.Errorf("write pid file: %w", err)
		}
		if err := os.Rename(temporary, l.PIDPath); err != nil {
			return fmt.Errorf("claim pid file: %w", err)
		}
		acquired = true
		return nil
	})
	return acquired, err
}

// Release gives the claim up if this process holds it.
func (l Lock) Release(ctx context.Context) error {
	return l.guard().Hold(ctx, func() error {
		holder, held := l.holder()
		if !held || holder != os.Getpid() {
			return nil
		}
		if err := os.Remove(l.PIDPath); err != nil && !errors.Is(err, fs.ErrNotExist) {
			return fmt.Errorf("remove pid file: %w", err)
		}
		return nil
	})
}

// Held reports whether a live process holds the claim.
func (l Lock) Held() bool {
	holder, held := l.holder()
	return held && isAlive(holder)
}

func (l Lock) holder() (int, bool) {
	info, err := files.Or(l.Files).Stat(l.PIDPath)
	if err != nil {
		return 0, false
	}
	if booted, known := bootTime(); known && info.ModTime().Before(booted) {
		return 0, false
	}
	text, err := files.Or(l.Files).ReadFile(l.PIDPath)
	if err != nil {
		return 0, false
	}
	pid, err := strconv.Atoi(strings.TrimSpace(string(text)))
	if err != nil || pid <= 0 {
		return 0, false
	}
	return pid, true
}

func (l Lock) guard() filelease.Lock {
	return filelease.Lock{Path: l.PIDPath + ".lock", Timeout: 10 * time.Second}
}
