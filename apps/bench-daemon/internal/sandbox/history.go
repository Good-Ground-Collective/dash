package sandbox

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"maps"
	"os"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/atomicfile"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
)

// history is what the engine cannot say: which releases of the base image this
// daemon pulled, since a pulled image carries no label of ours, and when each
// image and package store was last used.
type history struct {
	Pulled []string             `json:"pulled,omitempty"`
	Used   map[string]time.Time `json:"used,omitempty"`
}

// historyFile guards the history file, and keeps what last went wrong with it
// until a prune reports that, since a build may meet it first and must not fail
// for it.
type historyFile struct {
	mu        sync.Mutex
	unread    error
	unwritten error
}

// readHistory answers the kept history. One that cannot be read is empty, so
// that nothing is taken to be the daemon's for it.
func (b *Builder) readHistory() history {
	b.history.mu.Lock()
	defer b.history.mu.Unlock()
	return b.loadHistory()
}

// historyTrouble answers what has gone wrong with the history file since it was
// last asked, looking at the file once more.
func (b *Builder) historyTrouble() error {
	b.history.mu.Lock()
	defer b.history.mu.Unlock()

	b.loadHistory()
	err := errors.Join(b.history.unread, b.history.unwritten)
	b.history.unread, b.history.unwritten = nil, nil
	return err
}

// loadHistory is readHistory for a caller that holds the history's lock. The
// decoder's error is not kept, as it quotes the file.
func (b *Builder) loadHistory() history {
	var kept history
	if b.HistoryPath != "" {
		content, err := os.ReadFile(b.HistoryPath)
		switch {
		case errors.Is(err, fs.ErrNotExist):
		case err != nil:
			b.history.unread = fmt.Errorf("read the history of what the bench keeps: %w", err)
		case json.Unmarshal(content, &kept) != nil:
			kept = history{}
			b.history.unread = fmt.Errorf("the history file %s is damaged, so it was read as empty", b.HistoryPath)
		}
	}
	if kept.Used == nil {
		kept.Used = map[string]time.Time{}
	}
	return kept
}

// changeHistory keeps a change to the history. One that cannot be written fails
// nothing, as it only makes a later clean-up remove less, or in another order.
func (b *Builder) changeHistory(change func(*history)) {
	if b.HistoryPath == "" {
		return
	}
	b.history.mu.Lock()
	defer b.history.mu.Unlock()

	kept := b.loadHistory()
	change(&kept)
	content, err := json.Marshal(kept)
	if err == nil {
		err = atomicfile.Write(b.HistoryPath, content, 0o600)
	}
	if err != nil {
		b.history.unwritten = fmt.Errorf("keep the history of what the bench keeps: %w", err)
	}
}

// notePulled keeps that the daemon pulled ref, when it is a release of the base
// image.
func (b *Builder) notePulled(ref string) {
	if !strings.HasPrefix(ref, baseRepository+":"+baseTagPrefix) {
		return
	}
	b.changeHistory(func(kept *history) {
		if !slices.Contains(kept.Pulled, ref) {
			kept.Pulled = append(kept.Pulled, ref)
		}
	})
}

// forgetGone drops the pulled releases that are no longer among images, so
// that one its owner pulls again later is not taken for the daemon's, and
// answers the history. The current one may still be on its way.
func (b *Builder) forgetGone(images []docker.ImageUsage, current string) history {
	gone := func(ref string) bool {
		return ref != current && !slices.ContainsFunc(images, func(image docker.ImageUsage) bool { return slices.Contains(image.Tags, ref) })
	}
	if slices.ContainsFunc(b.readHistory().Pulled, gone) {
		b.changeHistory(func(kept *history) { kept.Pulled = slices.DeleteFunc(kept.Pulled, gone) })
	}
	return b.readHistory()
}

// noteUsed keeps that the image and the package store, each when named, were
// used now.
func (b *Builder) noteUsed(image, store string) {
	b.changeHistory(func(kept *history) {
		now := time.Now().UTC()
		maps.Copy(kept.Used, map[string]time.Time{image: now, store: now})
		delete(kept.Used, "")
	})
}

// imageUsed is when the image was last used, or built when that is not kept.
func (h history) imageUsed(image docker.ImageUsage) time.Time {
	if at, ok := h.Used[image.ID]; ok {
		return at
	}
	return time.Unix(image.Created, 0)
}
