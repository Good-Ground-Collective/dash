// Package filelease is the lock the dash hooks share between processes, kept
// as a directory of numbered leases. The daemon takes the same lock the hooks
// do, so it follows the hooks' protocol exactly.
package filelease

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"math/rand/v2"
	"path/filepath"
	"regexp"
	"strconv"
	"syscall"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/files"
)

const (
	defaultStale   = 2 * time.Second
	defaultTimeout = 2500 * time.Millisecond
)

var leaseEntry = regexp.MustCompile(`^(\d+)(\.released)?$`)

// ErrTimeout means the lock stayed held by someone else for longer than the
// lock waits.
var ErrTimeout = errors.New("timed out waiting for the lock")

// Lock is the lock at Path. Lease N is created with O_EXCL, so only one
// process ever holds generation N, and the newest generation is the lock. A
// process takes it by creating the generation after the newest one, once that
// one is released or older than Stale, which means its holder died.
//
// Nothing is moved aside or deleted on another process's behalf except
// superseded generations and a regular-file lock left by an earlier version of
// the hooks once it is older than Stale.
type Lock struct {
	Path string

	// Files reads and writes the folder Path is in. Nil means files.Host.
	Files files.FS

	// Stale is how old a lease must be before its holder counts as dead. Zero
	// means 2 seconds, which is what the hooks use.
	Stale time.Duration

	// Timeout is how long Hold waits for the lock. Zero means 2.5 seconds.
	Timeout time.Duration
}

// Hold runs work while holding the lock. It returns ErrTimeout, wrapped, when
// the lock can't be taken in time, and ctx's error as soon as ctx is done
// while it waits.
func (l Lock) Hold(ctx context.Context, work func() error) error {
	generation, err := l.acquire(ctx)
	if err != nil {
		return err
	}
	defer l.release(generation)
	return work()
}

func (l Lock) stale() time.Duration {
	if l.Stale == 0 {
		return defaultStale
	}
	return l.Stale
}

func (l Lock) timeout() time.Duration {
	if l.Timeout == 0 {
		return defaultTimeout
	}
	return l.Timeout
}

func (l Lock) acquire(ctx context.Context) (int, error) {
	started := time.Now()

	for attempt := 0; ; attempt++ {
		if err := ctx.Err(); err != nil {
			return 0, err
		}
		generation, ok, err := l.tryAcquire()
		if err != nil {
			return 0, err
		}
		if ok {
			return generation, nil
		}

		if waited := time.Since(started); waited > l.timeout() {
			return 0, fmt.Errorf("lock %s: waited %s: %w", l.Path, waited.Round(time.Millisecond), ErrTimeout)
		}
		pause := time.Duration(min(2+attempt, 20))*time.Millisecond + time.Duration(rand.Float64()*3*float64(time.Millisecond))
		if err := pauseFor(ctx, pause); err != nil {
			return 0, err
		}
	}
}

func pauseFor(ctx context.Context, d time.Duration) error {
	timer := time.NewTimer(d)
	defer timer.Stop()

	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-timer.C:
		return nil
	}
}

type newestLease struct {
	generation int
	released   bool

	legacy           bool
	legacyModifiedAt time.Time
}

func (l Lock) tryAcquire() (int, bool, error) {
	newest, err := l.newest()
	if err != nil {
		return 0, false, err
	}
	if newest.legacy {
		return 0, false, l.clearLegacy(newest.legacyModifiedAt)
	}
	free, err := l.isFree(newest)
	if err != nil || !free {
		return 0, false, err
	}

	generation := newest.generation + 1
	created, err := l.createExclusive(l.leasePath(generation))
	if err != nil || !created {
		return 0, false, err
	}

	current, err := l.newest()
	if err != nil {
		return 0, false, err
	}
	if current.generation != generation {
		return 0, false, l.removeFile(l.leasePath(generation))
	}
	if err := l.removeOlderThan(generation); err != nil {
		return 0, false, err
	}
	return generation, true, nil
}

func (l Lock) clearLegacy(modifiedAt time.Time) error {
	if time.Since(modifiedAt) > l.stale() {
		return l.removeFile(l.Path)
	}
	return nil
}

func (l Lock) isFree(newest newestLease) (bool, error) {
	if newest.generation == 0 || newest.released {
		return true, nil
	}

	info, err := files.Or(l.Files).Stat(l.leasePath(newest.generation))
	if errors.Is(err, fs.ErrNotExist) {
		return false, nil
	}
	if err != nil {
		return false, fmt.Errorf("stat lease: %w", err)
	}
	return time.Since(info.ModTime()) > l.stale(), nil
}

func (l Lock) newest() (newestLease, error) {
	entries, err := files.Or(l.Files).ReadDir(l.Path)
	if errors.Is(err, fs.ErrNotExist) {
		return newestLease{}, l.makeDirectory()
	}
	if errors.Is(err, syscall.ENOTDIR) {
		return l.legacyLease()
	}
	if err != nil {
		return newestLease{}, fmt.Errorf("list lock %s: %w", l.Path, err)
	}

	leases := map[int]bool{}
	released := map[int]bool{}
	for _, entry := range entries {
		generation, isReleased, ok := parseEntry(entry.Name())
		if !ok {
			continue
		}
		if isReleased {
			released[generation] = true
		} else {
			leases[generation] = true
		}
	}

	highest := 0
	for generation := range leases {
		highest = max(highest, generation)
	}
	return newestLease{generation: highest, released: released[highest]}, nil
}

func (l Lock) legacyLease() (newestLease, error) {
	info, err := files.Or(l.Files).Stat(l.Path)
	if errors.Is(err, fs.ErrNotExist) {
		return newestLease{}, nil
	}
	if err != nil {
		return newestLease{}, fmt.Errorf("stat lock %s: %w", l.Path, err)
	}
	return newestLease{legacy: true, legacyModifiedAt: info.ModTime()}, nil
}

func (l Lock) makeDirectory() error {
	if err := files.Or(l.Files).MkdirAll(l.Path, 0o755); err != nil && !errors.Is(err, fs.ErrExist) {
		return fmt.Errorf("create lock %s: %w", l.Path, err)
	}
	return nil
}

func (l Lock) release(generation int) {
	_, _ = l.createExclusive(l.leasePath(generation) + ".released")
}

func (l Lock) removeOlderThan(generation int) error {
	entries, err := files.Or(l.Files).ReadDir(l.Path)
	if err != nil {
		return nil
	}
	for _, entry := range entries {
		older, _, ok := parseEntry(entry.Name())
		if !ok || older >= generation {
			continue
		}
		if err := l.removeFile(filepath.Join(l.Path, entry.Name())); err != nil {
			return err
		}
	}
	return nil
}

func (l Lock) leasePath(generation int) string {
	return filepath.Join(l.Path, strconv.Itoa(generation))
}

func parseEntry(name string) (generation int, released, ok bool) {
	match := leaseEntry.FindStringSubmatch(name)
	if match == nil {
		return 0, false, false
	}
	generation, err := strconv.Atoi(match[1])
	if err != nil {
		return 0, false, false
	}
	return generation, match[2] != "", true
}

func (l Lock) createExclusive(file string) (bool, error) {
	err := files.Or(l.Files).Create(file, 0o644)
	if errors.Is(err, fs.ErrExist) || errors.Is(err, fs.ErrNotExist) || errors.Is(err, syscall.ENOTDIR) {
		return false, nil
	}
	if err != nil {
		return false, fmt.Errorf("create %s: %w", file, err)
	}
	return true, nil
}

func (l Lock) removeFile(file string) error {
	if err := files.Or(l.Files).Remove(file); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return fmt.Errorf("remove %s: %w", file, err)
	}
	return nil
}
