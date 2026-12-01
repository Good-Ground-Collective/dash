package machine

import (
	"context"
	"fmt"
	"math"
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

// disks reports each volume once. A volume that cannot be read is left out
// rather than failing the whole sample.
func (m *Meter) disks(ctx context.Context) []standards.BenchMetricsV1PayloadDisksElem {
	reported := []standards.BenchMetricsV1PayloadDisksElem{}

	partitions, err := disk.PartitionsWithContext(ctx, false)
	if err != nil {
		return reported
	}

	seen := map[string]bool{}
	for _, partition := range partitions {
		if len(reported) == maxDisks {
			break
		}
		if !isUserVolume(partition, runtime.GOOS) || seen[partition.Device] {
			continue
		}
		usage, err := disk.UsageWithContext(ctx, partition.Mountpoint)
		if err != nil || usage.Total == 0 || len(partition.Mountpoint) > 1024 {
			continue
		}
		seen[partition.Device] = true
		reported = append(reported, standards.BenchMetricsV1PayloadDisksElem{
			Volume:     partition.Mountpoint,
			UsedBytes:  int(usage.Used),
			TotalBytes: int(usage.Total),
		})
	}
	return reported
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
// would only repeat it. On macOS a volume must also be local, which that
// system's mount flags say with "local"; Linux mounts carry no such flag, so
// goos says which rule applies.
func isUserVolume(partition disk.PartitionStat, goos string) bool {
	if partition.Mountpoint == "" || strings.HasPrefix(partition.Mountpoint, "/System/Volumes/") {
		return false
	}
	if notVolumeTypes[strings.ToLower(partition.Fstype)] {
		return false
	}
	return goos != "darwin" || slices.Contains(partition.Opts, "local")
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
