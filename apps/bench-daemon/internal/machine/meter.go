package machine

import (
	"context"
	"fmt"
	"math"
	"regexp"
	"runtime"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/shirou/gopsutil/v4/cpu"
	"github.com/shirou/gopsutil/v4/disk"
	"github.com/shirou/gopsutil/v4/mem"
	"github.com/shirou/gopsutil/v4/net"

	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const (
	maxDisks = 64
	maxCount = 1<<53 - 1
)

// Meter samples the bench's resource use. Network traffic is counted between
// one sample and the next, so a Meter is kept for as long as the daemon runs,
// and its first sample reports no traffic.
type Meter struct {
	// Now is the clock stamped on each sample. A nil Now means time.Now.
	Now func() time.Time

	mu       sync.Mutex
	previous *net.IOCountersStat
}

// Measure takes one sample of processor, memory, disk and network use.
func (m *Meter) Measure(ctx context.Context) (standards.BenchMetricsV1Payload, error) {
	now := time.Now
	if m.Now != nil {
		now = m.Now
	}
	sampledAt := now().UTC().Truncate(time.Millisecond)

	busy, err := cpu.PercentWithContext(ctx, 0, false)
	if err != nil {
		return standards.BenchMetricsV1Payload{}, fmt.Errorf("read processor use: %w", err)
	}
	if len(busy) != 1 {
		return standards.BenchMetricsV1Payload{}, fmt.Errorf("read processor use: %d readings, want 1", len(busy))
	}

	memory, err := mem.VirtualMemoryWithContext(ctx)
	if err != nil {
		return standards.BenchMetricsV1Payload{}, fmt.Errorf("read memory use: %w", err)
	}

	traffic, err := m.traffic(ctx)
	if err != nil {
		return standards.BenchMetricsV1Payload{}, err
	}

	return standards.BenchMetricsV1Payload{
		SampledAt:  sampledAt,
		CpuPercent: clampPercent(busy[0]),
		Memory:     standards.BenchMetricsV1PayloadMemory{UsedBytes: int(memory.Used), TotalBytes: int(memory.Total)},
		Disks:      m.disks(ctx),
		Network:    traffic,
	}, nil
}

func (m *Meter) traffic(ctx context.Context) (standards.BenchMetricsV1PayloadNetwork, error) {
	counters, err := net.IOCountersWithContext(ctx, false)
	if err != nil {
		return standards.BenchMetricsV1PayloadNetwork{}, fmt.Errorf("read network traffic: %w", err)
	}
	if len(counters) != 1 {
		return standards.BenchMetricsV1PayloadNetwork{}, fmt.Errorf("read network traffic: %d totals, want 1", len(counters))
	}

	m.mu.Lock()
	defer m.mu.Unlock()

	previous := m.previous
	m.previous = &counters[0]
	if previous == nil {
		return standards.BenchMetricsV1PayloadNetwork{}, nil
	}
	return standards.BenchMetricsV1PayloadNetwork{
		BytesIn:  counterGrowth(previous.BytesRecv, counters[0].BytesRecv),
		BytesOut: counterGrowth(previous.BytesSent, counters[0].BytesSent),
	}, nil
}

// disks reports the bench's storage. A bench whose mounts cannot be listed
// reports none rather than failing the whole sample.
func (m *Meter) disks(ctx context.Context) []standards.BenchMetricsV1PayloadDisksElem {
	partitions, err := disk.PartitionsWithContext(ctx, false)
	if err != nil {
		return []standards.BenchMetricsV1PayloadDisksElem{}
	}
	return measureVolumes(ctx, partitions, runtime.GOOS, disk.UsageWithContext)
}

// measureVolumes reports each piece of storage once, by the first of its
// volumes that can be read.
func measureVolumes(ctx context.Context, partitions []disk.PartitionStat, goos string, usageOf func(ctx context.Context, mountpoint string) (*disk.UsageStat, error)) []standards.BenchMetricsV1PayloadDisksElem {
	reported := []standards.BenchMetricsV1PayloadDisksElem{}
	seen := map[string]bool{}
	for _, partition := range partitions {
		if len(reported) == maxDisks {
			break
		}
		storage := storageOf(partition, goos)
		if !isUserVolume(partition, goos) || seen[storage] {
			continue
		}
		usage, err := usageOf(ctx, partition.Mountpoint)
		if err != nil || usage.Total == 0 || len(partition.Mountpoint) > 1024 {
			continue
		}
		seen[storage] = true
		reported = append(reported, standards.BenchMetricsV1PayloadDisksElem{
			Volume:     partition.Mountpoint,
			UsedBytes:  int(usage.Used),
			TotalBytes: int(usage.Total),
		})
	}
	return reported
}

// apfsVolume matches the device of an APFS volume or snapshot, such as
// /dev/disk3s1s1, and captures its container's, /dev/disk3.
var apfsVolume = regexp.MustCompile(`^(/dev/disk\d+)s\d+`)

// storageOf names the storage a volume takes its space from. The volumes of one
// APFS container share its space, and each gives the whole container as its
// size, so they answer the same name. Any other volume is its own storage.
func storageOf(partition disk.PartitionStat, goos string) string {
	if goos == "darwin" && strings.EqualFold(partition.Fstype, "apfs") {
		if match := apfsVolume.FindStringSubmatch(partition.Device); match != nil {
			return match[1]
		}
	}
	return partition.Device
}

// notVolumeTypes are file systems that are not storage a person manages:
// pseudo file systems, read-only images, overlays and network mounts.
var notVolumeTypes = map[string]bool{
	"devfs": true, "autofs": true, "squashfs": true, "overlay": true, "tmpfs": true,
	"devtmpfs": true, "proc": true, "sysfs": true, "cgroup": true, "cgroup2": true,
	"nfs": true, "nfs4": true, "cifs": true, "smbfs": true, "afpfs": true, "webdav": true,
	"fuse.sshfs": true, "fuse.gvfsd-fuse": true, "fusectl": true,
}

// isUserVolume is false for pseudo, image and network file systems, and for the
// macOS system volumes that share the space of the volume mounted at /, which
// would only repeat it. Mount flags and devices differ by system, so goos says
// which rules apply.
func isUserVolume(partition disk.PartitionStat, goos string) bool {
	if partition.Mountpoint == "" || strings.HasPrefix(partition.Mountpoint, "/System/Volumes/") {
		return false
	}
	if notVolumeTypes[strings.ToLower(partition.Fstype)] {
		return false
	}
	return goos != "darwin" || isMacStorage(partition)
}

// isMacStorage is whether a macOS volume is local storage on a disk. Xcode's
// devicefs is marked local but has no disk behind it. The system volume at / is
// read-only; any other read-only volume is taken for a mounted image, such as a
// simulator runtime or an installer, whose file already takes up space on the
// disk that holds it. That also leaves out a disk the bench can only read, such
// as an NTFS drive.
func isMacStorage(partition disk.PartitionStat) bool {
	return strings.HasPrefix(partition.Device, "/dev/disk") &&
		slices.Contains(partition.Opts, "local") &&
		(partition.Mountpoint == "/" || !slices.Contains(partition.Opts, "ro"))
}

// counterGrowth is how far a counter that only grows has moved. A counter
// that went down was reset, and its growth since is not known, so it counts as none.
func counterGrowth(before, after uint64) int {
	if after < before {
		return 0
	}
	return int(min(after-before, maxCount))
}

func clampPercent(percent float64) float64 {
	if math.IsNaN(percent) {
		return 0
	}
	return math.Max(0, math.Min(100, percent))
}
