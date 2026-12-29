package sandbox

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/selfupdate"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/settings"
)

const (
	defaultImageCapBytes = 20_000_000_000
	defaultStoreCapBytes = 10_000_000_000

	// minCacheUnused keeps the trim of the build cache off what a build under
	// way has just used.
	minCacheUnused = time.Hour
)

// DiskLimits is how much the bench keeps on disk between tasks. ImageBytes
// covers the images and the build cache, half each, and StoreBytes the package
// stores together.
type DiskLimits struct {
	ImageBytes int64
	StoreBytes int64
}

// DiskFrom is the limits of a bench's settings, with 20 GB and 10 GB for what
// they leave out. A limit that is not positive is refused.
func DiskFrom(set settings.SandboxDisk) (DiskLimits, error) {
	limits := DiskLimits{ImageBytes: defaultImageCapBytes, StoreBytes: defaultStoreCapBytes}
	if set.SandboxImageCapBytes != nil {
		limits.ImageBytes = *set.SandboxImageCapBytes
	}
	if set.SandboxStoreCapBytes != nil {
		limits.StoreBytes = *set.SandboxStoreCapBytes
	}

	switch {
	case limits.ImageBytes < 2:
		return DiskLimits{}, errors.New("sandboxImageCapBytes in config.json must be at least 2")
	case limits.StoreBytes < 1:
		return DiskLimits{}, errors.New("sandboxStoreCapBytes in config.json must be at least 1")
	}
	return limits, nil
}

// Prune brings what the bench keeps on disk within its limits: the images it
// built and the older base images it pulled, least recently used first, then
// the build cache, which is the whole machine's, and then its package stores.
// keep answers the IDs of images that stay, such as those a chat may resume in.
// It is asked again as each image is removed, since a chat may be suspended
// while the clean-up runs, and no image is removed when it fails. Prune
// forces nothing, so what a container uses stays. Without a bench value it
// removes no image and no volume. It also answers what went wrong with the
// history file since the prune before, which stops none of this.
func (b *Builder) Prune(ctx context.Context, keep Kept) error {
	if b.DiskLimits == nil {
		return nil
	}
	limits, err := b.DiskLimits()
	if err != nil {
		return fmt.Errorf("read the bench's disk limits: %w", err)
	}
	imageShare := limits.ImageBytes / 2

	return errors.Join(
		b.pruneImages(ctx, imageShare, keep),
		b.trimBuildCache(ctx, imageShare),
		b.pruneStores(ctx, limits.StoreBytes),
		b.historyTrouble(),
	)
}

// Kept answers the IDs of the images a clean-up must leave.
type Kept func(context.Context) ([]string, error)

// pruneImages removes one image at a time and measures again, until the layers
// that Dash's images hold, each counted once, are within the limit. Images that
// must stay count too. It removes none when the engine does not say how large
// the layers are, and none whose removal could free nothing.
func (b *Builder) pruneImages(ctx context.Context, limit int64, keep Kept) error {
	bench := b.bench()
	if bench == "" {
		return nil
	}
	current, err := b.baseReference()
	if err != nil {
		current = ""
	}

	book, passed := layerBook{}, map[string]bool{}
	var failures []error
	for ctx.Err() == nil {
		usage, err := b.Engine.DiskUsage(ctx, docker.DiskImages)
		if err != nil {
			return errors.Join(append(failures, fmt.Errorf("measure the images: %w", err))...)
		}
		kept := b.forgetGone(usage.Images, current)
		staying, err := keep(ctx)
		if err != nil {
			return errors.Join(append(failures, fmt.Errorf("read which images stay: %w", err))...)
		}
		counted := slices.DeleteFunc(usage.Images, func(image docker.ImageUsage) bool {
			return !dashImage(image.Tags, image.Labels, bench, current, kept.Pulled)
		})
		if surelyWithin(counted, limit) {
			break
		}
		counted, err = book.read(ctx, b.Engine, counted)
		if err != nil {
			return errors.Join(append(failures, fmt.Errorf("measure the layers of the images, so no more are removed: %w", err))...)
		}

		room := book.heldBy(counted)
		if room.total <= limit {
			break
		}
		removable := slices.DeleteFunc(counted, func(image docker.ImageUsage) bool {
			return passed[image.ID] || image.Containers != 0 || slices.Contains(staying, image.ID) ||
				!ownImage(image.Tags, image.Labels, bench, current, kept.Pulled) ||
				b.holds.anyHeld(append([]string{image.ID}, image.Tags...))
		})
		slices.SortStableFunc(removable, func(a, b docker.ImageUsage) int { return kept.imageUsed(a).Compare(kept.imageUsed(b)) })
		next := room.nextToGo(removable)
		if next == nil {
			break
		}

		passed[next.ID] = true
		if err := b.removeImage(ctx, next.ID, bench, current, kept.Pulled, keep); err != nil {
			failures = append(failures, err)
		}
	}
	return errors.Join(failures...)
}

// surelyWithin says whether the images are within the limit even if they share
// nothing. It cannot tell for one the engine gives no size.
func surelyWithin(images []docker.ImageUsage, limit int64) bool {
	var total int64
	for _, image := range images {
		if image.Size <= 0 {
			return false
		}
		total += image.Size
	}
	return total <= limit
}

// removeImage looks at the image's tags again just before it removes them,
// since its owner may have tagged it. It asks keep once no stack holds the
// image and none can take it, so that a stack which has given it up has
// recorded it by then.
func (b *Builder) removeImage(ctx context.Context, id, bench, current string, pulled []string, keep Kept) error {
	image, err := b.Engine.InspectImage(ctx, id)
	if errors.Is(err, docker.ErrNotFound) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("look at the image %s: %w", id, err)
	}
	if !ownImage(image.Tags, image.Labels, bench, current, pulled) {
		return nil
	}

	_, err = b.holds.remove(append([]string{id}, image.Tags...), func() error {
		staying, err := keep(ctx)
		if err != nil {
			return fmt.Errorf("read which images stay: %w", err)
		}
		if slices.Contains(staying, id) {
			return nil
		}
		for _, tag := range image.Tags {
			if err := b.Engine.RemoveImage(ctx, tag); err != nil && !errors.Is(err, docker.ErrNotFound) {
				return err
			}
		}
		return nil
	})
	if err != nil && !errors.Is(err, docker.ErrConflict) {
		return fmt.Errorf("remove the image %s: %w", id, err)
	}
	return nil
}

// ownImage says whether every name of the image is the daemon's own: an image
// this bench built, under its cache's names, or an older release of the base
// image that it pulled. An image with any other name is left, as is one with
// none.
func ownImage(tags []string, labels map[string]string, bench, current string, pulled []string) bool {
	if len(tags) == 0 {
		return false
	}
	built := builtHere(labels, bench)
	return !slices.ContainsFunc(tags, func(tag string) bool {
		cached := built && strings.HasPrefix(tag, cacheRepository)
		return !cached && !(slices.Contains(pulled, tag) && olderBase(tag, current))
	})
}

// dashImage says whether the image counts towards the limit: one this bench
// built that still has a name under its cache's, or a release of the base image
// that is the current one or that it pulled. Its owner may have named it too.
func dashImage(tags []string, labels map[string]string, bench, current string, pulled []string) bool {
	built := builtHere(labels, bench)
	return slices.ContainsFunc(tags, func(tag string) bool {
		return tag == current || slices.Contains(pulled, tag) || built && strings.HasPrefix(tag, cacheRepository)
	})
}

func builtHere(labels map[string]string, bench string) bool {
	return labels[LabelBenchImage] == bench && labels[LabelBenchDaemon] == benchDaemonValue
}

// olderBase says whether tag is a release of the base image before current.
func olderBase(tag, current string) bool {
	version := func(ref string) (selfupdate.Version, bool) {
		named, found := strings.CutPrefix(ref, baseRepository+":"+baseTagPrefix)
		if !found {
			return selfupdate.Version{}, false
		}
		return selfupdate.ParseVersion(named)
	}
	held, ok := version(tag)
	now, known := version(current)
	return ok && known && held.Compare(now) < 0
}

// trimBuildCache trims the build cache to the limit when it is over it, oldest
// first. The engine cannot tell whose the cache is.
func (b *Builder) trimBuildCache(ctx context.Context, limit int64) error {
	usage, err := b.Engine.DiskUsage(ctx, docker.DiskBuildCache)
	if err != nil {
		return fmt.Errorf("measure the build cache: %w", err)
	}
	if usage.CacheBytes() <= limit {
		return nil
	}
	if _, err := b.Engine.PruneBuildCache(ctx, docker.CacheLimits{KeepBytes: limit, MinUnused: minCacheUnused}); err != nil {
		return fmt.Errorf("trim the build cache: %w", err)
	}
	return nil
}

// pruneStores removes this bench's package stores, least recently used first,
// until those left are within the limit. One a container uses stays.
func (b *Builder) pruneStores(ctx context.Context, limit int64) error {
	bench := b.bench()
	if bench == "" {
		return nil
	}
	usage, err := b.Engine.DiskUsage(ctx, docker.DiskVolumes)
	if err != nil {
		return fmt.Errorf("measure the package stores: %w", err)
	}
	kept := b.readHistory()

	var stores []docker.VolumeUsage
	var total int64
	for _, volume := range usage.Volumes {
		if volume.Labels[LabelBench] == bench && strings.HasPrefix(volume.Name, storeVolumePrefix) {
			stores = append(stores, volume)
			total += max(0, volume.UsageData.Size)
		}
	}
	used := func(volume docker.VolumeUsage) time.Time {
		if at, ok := kept.Used[volume.Name]; ok {
			return at
		}
		return volume.CreatedAt
	}
	slices.SortFunc(stores, func(a, b docker.VolumeUsage) int { return used(a).Compare(used(b)) })

	var failures []error
	for _, store := range stores {
		if total <= limit {
			break
		}
		if store.UsageData.RefCount != 0 {
			continue
		}
		removed, err := b.holds.remove([]string{store.Name}, func() error { return b.Engine.RemoveVolume(ctx, store.Name) })
		switch {
		case errors.Is(err, docker.ErrConflict):
		case err != nil && !errors.Is(err, docker.ErrNotFound):
			failures = append(failures, fmt.Errorf("remove the volume %s: %w", store.Name, err))
		case removed:
			total -= max(0, store.UsageData.Size)
		}
	}
	return errors.Join(failures...)
}
