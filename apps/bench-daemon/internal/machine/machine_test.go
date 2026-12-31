package machine

import (
	"context"
	"math"
	"os"
	"path/filepath"
	"testing"

	"github.com/google/go-cmp/cmp"
	"github.com/shirou/gopsutil/v4/disk"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/harness"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

func TestTotalsGatherInstancesUnderEachWatchedName(t *testing.T) {
	gathered := newTotals([]string{"claude", "codex", "claude", "", "node"})

	gathered.add("claude", 12.5, 100)
	gathered.add("claude", 7.5, 50)
	gathered.add("node", 1, 10)

	got := gathered.payload().Processes
	want := []watchedEntry{
		{Name: "claude", Running: true, Instances: 2, CpuPercent: 20, MemoryBytes: 150},
		{Name: "codex"},
		{Name: "node", Running: true, Instances: 1, CpuPercent: 1, MemoryBytes: 10},
	}
	if diff := cmp.Diff(want, got); diff != "" {
		t.Errorf("payload() entries (-want +got):\n%s", diff)
	}
}

func TestTotalsWatchOnlyTheNamesOnTheList(t *testing.T) {
	gathered := newTotals([]string{"claude"})

	if !gathered.watches("claude") {
		t.Error(`watches("claude") = false, want true`)
	}
	if gathered.watches("Claude") {
		t.Error(`watches("Claude") = true, want false: names match exactly`)
	}
}

func TestTotalsHoldNoMoreThanAMessageDoes(t *testing.T) {
	names := make([]string, 0, 300)
	for i := range 300 {
		names = append(names, "process-"+string(rune('a'+i%26))+string(rune('a'+i/26)))
	}

	got := len(newTotals(names).payload().Processes)

	if got != maxWatched {
		t.Errorf("entries for 300 names = %d, want %d", got, maxWatched)
	}
}

func TestEmptyWatchListAnswersAnEmptyList(t *testing.T) {
	got := newTotals(nil).payload()

	if got.Processes == nil || len(got.Processes) != 0 {
		t.Errorf("payload() for no names = %#v, want an empty non-nil list", got.Processes)
	}
}

func TestCounterGrowth(t *testing.T) {
	tests := []struct {
		name          string
		before, after uint64
		want          int
	}{
		{"grew", 100, 250, 150},
		{"unchanged", 100, 100, 0},
		{"reset", 500, 20, 0},
		{"past what a message can count", 0, math.MaxUint64, maxCount},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			if got := counterGrowth(test.before, test.after); got != test.want {
				t.Errorf("counterGrowth(%d, %d) = %d, want %d", test.before, test.after, got, test.want)
			}
		})
	}
}

func TestClampPercent(t *testing.T) {
	tests := []struct{ in, want float64 }{{-3, 0}, {42.5, 42.5}, {140, 100}, {math.NaN(), 0}}
	for _, test := range tests {
		if got := clampPercent(test.in); got != test.want {
			t.Errorf("clampPercent(%v) = %v, want %v", test.in, got, test.want)
		}
	}
}

func TestFitTrimsToTheLimitWithoutSplittingACharacter(t *testing.T) {
	tests := []struct {
		name  string
		in    string
		limit int
		want  string
	}{
		{"short", "  host  ", 10, "host"},
		{"empty", "   ", 10, unknown},
		{"too long", "abcdef", 3, "abc"},
		{"split character", "aé", 2, "a"},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			if got := fit(test.in, test.limit); got != test.want {
				t.Errorf("fit(%q, %d) = %q, want %q", test.in, test.limit, got, test.want)
			}
		})
	}
}

func TestIsUserVolume(t *testing.T) {
	local := []string{"rw", "local"}
	tests := []struct {
		name      string
		goos      string
		partition disk.PartitionStat
		want      bool
	}{
		{"macOS root", "darwin", disk.PartitionStat{Device: "/dev/disk3s1s1", Mountpoint: "/", Fstype: "apfs", Opts: []string{"ro", "local"}}, true},
		{"macOS external volume", "darwin", disk.PartitionStat{Device: "/dev/disk5s1", Mountpoint: "/Volumes/Backup", Fstype: "apfs", Opts: local}, true},
		{"macOS mounted installer", "darwin", disk.PartitionStat{Device: "/dev/disk12s1", Mountpoint: "/Volumes/Installer", Fstype: "hfs", Opts: []string{"ro", "local"}}, false},
		{"macOS read-only NTFS drive", "darwin", disk.PartitionStat{Device: "/dev/disk4s1", Mountpoint: "/Volumes/Windows", Fstype: "ntfs", Opts: []string{"ro", "local"}}, false},
		{"macOS device folder", "darwin", disk.PartitionStat{Device: "devices", Mountpoint: "/Users/me/Library/Developer/CoreDevice/DeviceFS", Fstype: "devicefs", Opts: local}, false},
		{"macOS system data volume", "darwin", disk.PartitionStat{Mountpoint: "/System/Volumes/Data", Fstype: "apfs", Opts: local}, false},
		{"macOS devfs", "darwin", disk.PartitionStat{Mountpoint: "/dev", Fstype: "devfs", Opts: local}, false},
		{"macOS smb mount without local", "darwin", disk.PartitionStat{Mountpoint: "/Volumes/share", Fstype: "smbfs", Opts: []string{"rw"}}, false},
		{"macOS volume without local", "darwin", disk.PartitionStat{Device: "/dev/disk6s1", Mountpoint: "/Volumes/odd", Fstype: "apfs", Opts: []string{"rw"}}, false},
		{"Linux root has no local flag", "linux", disk.PartitionStat{Mountpoint: "/", Fstype: "ext4", Opts: []string{"rw", "relatime"}}, true},
		{"Linux snap squashfs", "linux", disk.PartitionStat{Mountpoint: "/snap/core22/1234", Fstype: "squashfs", Opts: []string{"ro"}}, false},
		{"Linux nfs", "linux", disk.PartitionStat{Mountpoint: "/mnt/nfs", Fstype: "nfs4", Opts: []string{"rw"}}, false},
		{"Linux cifs", "linux", disk.PartitionStat{Mountpoint: "/mnt/cifs", Fstype: "cifs", Opts: []string{"rw"}}, false},
		{"Linux sshfs", "linux", disk.PartitionStat{Mountpoint: "/mnt/ssh", Fstype: "fuse.sshfs", Opts: []string{"rw"}}, false},
		{"Linux overlay", "linux", disk.PartitionStat{Mountpoint: "/var/lib/docker/overlay2/x", Fstype: "overlay", Opts: []string{"rw"}}, false},
		{"Linux tmpfs", "linux", disk.PartitionStat{Mountpoint: "/run", Fstype: "tmpfs", Opts: []string{"rw"}}, false},
		{"no mountpoint", "linux", disk.PartitionStat{Fstype: "ext4"}, false},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			if got := isUserVolume(test.partition, test.goos); got != test.want {
				t.Errorf("isUserVolume(%+v, %q) = %v, want %v", test.partition, test.goos, got, test.want)
			}
		})
	}
}

func TestMeasureVolumesCountsEachDiskOnce(t *testing.T) {
	const gib = 1 << 30
	writable, readOnly := []string{"rw", "local"}, []string{"ro", "local"}
	type mount struct {
		partition disk.PartitionStat
		usedGiB   int
		totalGiB  int
	}
	tests := []struct {
		name   string
		goos   string
		mounts []mount
		want   []standards.BenchMetricsV1PayloadDisksElem
	}{
		{
			name: "a Mac with its recovery volume mounted",
			goos: "darwin",
			mounts: []mount{
				{disk.PartitionStat{Device: "/dev/disk3s1s1", Mountpoint: "/", Fstype: "apfs", Opts: readOnly}, 97, 926},
				{disk.PartitionStat{Device: "/dev/disk3s5", Mountpoint: "/System/Volumes/Data", Fstype: "apfs", Opts: writable}, 97, 926},
				{disk.PartitionStat{Device: "/dev/disk3s3", Mountpoint: "/Volumes/Recovery", Fstype: "apfs", Opts: writable}, 97, 926},
			},
			want: []standards.BenchMetricsV1PayloadDisksElem{{Volume: "/", UsedBytes: 97 * gib, TotalBytes: 926 * gib}},
		},
		{
			name: "a Mac with simulators, an installer and Xcode's device folder",
			goos: "darwin",
			mounts: []mount{
				{disk.PartitionStat{Device: "/dev/disk3s3s1", Mountpoint: "/", Fstype: "apfs", Opts: readOnly}, 245, 460},
				{disk.PartitionStat{Device: "/dev/disk5s1", Mountpoint: "/private/var/run/com.apple.security.cryptexd/mnt/SimulatorRuntime", Fstype: "apfs", Opts: readOnly}, 17, 18},
				{disk.PartitionStat{Device: "/dev/disk7s1", Mountpoint: "/Library/Developer/CoreSimulator/Volumes/iOS_23D8133", Fstype: "apfs", Opts: readOnly}, 16, 17},
				{disk.PartitionStat{Device: "/dev/disk12s1", Mountpoint: "/Volumes/Installer", Fstype: "hfs", Opts: readOnly}, 1, 1},
				{disk.PartitionStat{Device: "devices", Mountpoint: "/Users/me/Library/Developer/CoreDevice/DeviceFS", Fstype: "devicefs", Opts: writable}, 0, 1024},
			},
			want: []standards.BenchMetricsV1PayloadDisksElem{{Volume: "/", UsedBytes: 245 * gib, TotalBytes: 460 * gib}},
		},
		{
			name: "a Mac with an external disk of two volumes",
			goos: "darwin",
			mounts: []mount{
				{disk.PartitionStat{Device: "/dev/disk3s1s1", Mountpoint: "/", Fstype: "apfs", Opts: readOnly}, 97, 926},
				{disk.PartitionStat{Device: "/dev/disk30s1", Mountpoint: "/Volumes/Backup", Fstype: "apfs", Opts: writable}, 10, 500},
				{disk.PartitionStat{Device: "/dev/disk30s2", Mountpoint: "/Volumes/Media", Fstype: "apfs", Opts: writable}, 10, 500},
			},
			want: []standards.BenchMetricsV1PayloadDisksElem{
				{Volume: "/", UsedBytes: 97 * gib, TotalBytes: 926 * gib},
				{Volume: "/Volumes/Backup", UsedBytes: 10 * gib, TotalBytes: 500 * gib},
			},
		},
		{
			name: "a Mac with an external disk of two exFAT partitions",
			goos: "darwin",
			mounts: []mount{
				{disk.PartitionStat{Device: "/dev/disk3s1s1", Mountpoint: "/", Fstype: "apfs", Opts: readOnly}, 97, 926},
				{disk.PartitionStat{Device: "/dev/disk4s1", Mountpoint: "/Volumes/Camera", Fstype: "exfat", Opts: writable}, 5, 60},
				{disk.PartitionStat{Device: "/dev/disk4s2", Mountpoint: "/Volumes/Archive", Fstype: "exfat", Opts: writable}, 20, 400},
			},
			want: []standards.BenchMetricsV1PayloadDisksElem{
				{Volume: "/", UsedBytes: 97 * gib, TotalBytes: 926 * gib},
				{Volume: "/Volumes/Camera", UsedBytes: 5 * gib, TotalBytes: 60 * gib},
				{Volume: "/Volumes/Archive", UsedBytes: 20 * gib, TotalBytes: 400 * gib},
			},
		},
		{
			name: "Linux with a read-only disk and a device mounted twice",
			goos: "linux",
			mounts: []mount{
				{disk.PartitionStat{Device: "/dev/sda1", Mountpoint: "/", Fstype: "ext4", Opts: []string{"rw"}}, 40, 200},
				{disk.PartitionStat{Device: "/dev/sda1", Mountpoint: "/srv", Fstype: "ext4", Opts: []string{"rw"}}, 40, 200},
				{disk.PartitionStat{Device: "/dev/sda2", Mountpoint: "/archive", Fstype: "ext4", Opts: []string{"ro"}}, 5, 50},
			},
			want: []standards.BenchMetricsV1PayloadDisksElem{
				{Volume: "/", UsedBytes: 40 * gib, TotalBytes: 200 * gib},
				{Volume: "/archive", UsedBytes: 5 * gib, TotalBytes: 50 * gib},
			},
		},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			partitions := []disk.PartitionStat{}
			usage := map[string]*disk.UsageStat{}
			for _, mount := range test.mounts {
				partitions = append(partitions, mount.partition)
				usage[mount.partition.Mountpoint] = &disk.UsageStat{Used: uint64(mount.usedGiB) * gib, Total: uint64(mount.totalGiB) * gib}
			}

			got := measureVolumes(t.Context(), partitions, test.goos, func(_ context.Context, mountpoint string) (*disk.UsageStat, error) {
				return usage[mountpoint], nil
			})

			if diff := cmp.Diff(test.want, got); diff != "" {
				t.Errorf("measureVolumes() mismatch (-want +got):\n%s", diff)
			}
		})
	}
}

func TestHostDescribesThisMachineWithinTheMessageLimits(t *testing.T) {
	info, err := Host{DaemonVersion: "1.2.3"}.Info(t.Context())
	if err != nil {
		t.Fatalf("Info() failed: %v", err)
	}

	if info.Hostname == "" || info.Os.Name == "" || info.Os.Version == "" || info.Architecture == "" || info.Cpu.Model == "" {
		t.Errorf("Info() = %+v, want no empty text", info)
	}
	if info.Cpu.Cores < 1 || info.MemoryTotalBytes <= 0 {
		t.Errorf("Info() cores = %d, memory = %d, want both above 0", info.Cpu.Cores, info.MemoryTotalBytes)
	}
	if info.DaemonVersion != "1.2.3" {
		t.Errorf("Info() daemon version = %q, want 1.2.3", info.DaemonVersion)
	}
}

func TestMeterSamplesWithinTheMessageLimits(t *testing.T) {
	meter := &Meter{}

	first, err := meter.Measure(t.Context())
	if err != nil {
		t.Fatalf("Measure() failed: %v", err)
	}
	second, err := meter.Measure(t.Context())
	if err != nil {
		t.Fatalf("Measure() the second time failed: %v", err)
	}

	if first.Network.BytesIn != 0 || first.Network.BytesOut != 0 {
		t.Errorf("first sample's network = %+v, want no traffic: there is nothing to compare with", first.Network)
	}
	if second.SampledAt.Before(first.SampledAt) {
		t.Errorf("second sample was taken at %v, before the first at %v", second.SampledAt, first.SampledAt)
	}
	if second.CpuPercent < 0 || second.CpuPercent > 100 {
		t.Errorf("cpuPercent = %v, want 0 to 100", second.CpuPercent)
	}
	if second.Memory.TotalBytes <= 0 || second.Memory.UsedBytes > second.Memory.TotalBytes {
		t.Errorf("memory = %+v, want used within a positive total", second.Memory)
	}
	if second.Disks == nil || len(second.Disks) > maxDisks {
		t.Errorf("disks = %d entries (nil %v), want a non-nil list within the limit", len(second.Disks), second.Disks == nil)
	}
}

func TestWatcherFindsATestProcessByItsName(t *testing.T) {
	executable, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	name := filepath.Base(executable)
	if len(name) > 15 {
		t.Skipf("the test binary's name %q is longer than the 15 characters Linux keeps", name)
	}

	got, err := (&Watcher{}).Watch(t.Context(), []string{name, "no-such-process-name"})
	if err != nil {
		t.Fatalf("Watch() failed: %v", err)
	}

	if len(got.Processes) != 2 {
		t.Fatalf("Watch() = %+v, want an entry for each of the two names", got.Processes)
	}
	if found := got.Processes[0]; !found.Running || found.Instances < 1 || found.MemoryBytes <= 0 {
		t.Errorf("entry for %q = %+v, want running with memory", name, found)
	}
	if missing := got.Processes[1]; missing.Running || missing.Instances != 0 {
		t.Errorf("entry for a name nothing runs = %+v, want not running", missing)
	}
}

type fixedTooling struct{ tooling harness.Tooling }

func (f fixedTooling) Read(context.Context) harness.Tooling { return f.tooling }

func TestHostReportsThePluginVersionsItIsGiven(t *testing.T) {
	plugins := []standards.BenchInfoV1PayloadPluginsElem{{ID: "dash-heartbeats@dash", Version: "1.21.0"}}
	host := Host{Tooling: fixedTooling{harness.Tooling{Plugins: plugins, DashHooksVersion: "1.4.2"}}}

	info, err := host.Info(t.Context())
	if err != nil {
		t.Fatalf("Info() failed: %v", err)
	}

	if diff := cmp.Diff(plugins, info.Plugins); diff != "" {
		t.Errorf("Info() plugins (-want +got):\n%s", diff)
	}
	if info.DashHooksVersion == nil || *info.DashHooksVersion != "1.4.2" {
		t.Errorf("Info() dash-hooks version = %v, want 1.4.2", info.DashHooksVersion)
	}
}

func TestHostLeavesPluginFieldsOutWhenNothingWasRead(t *testing.T) {
	info, err := Host{Tooling: fixedTooling{}}.Info(t.Context())
	if err != nil {
		t.Fatalf("Info() failed: %v", err)
	}

	if info.Plugins != nil || info.DashHooksVersion != nil {
		t.Errorf("Info() plugins = %v, dash-hooks version = %v, want both absent", info.Plugins, info.DashHooksVersion)
	}
}

type fixedTasks struct {
	tasks *standards.BenchInfoV1PayloadTasks
}

func (f fixedTasks) Read(context.Context) *standards.BenchInfoV1PayloadTasks { return f.tasks }

func TestHostReportsTheTasksItIsGiven(t *testing.T) {
	reason := "Node is missing"
	tasks := &standards.BenchInfoV1PayloadTasks{Ready: false, Reason: &reason}

	info, err := Host{Tasks: fixedTasks{tasks}}.Info(t.Context())
	if err != nil {
		t.Fatalf("Info() failed: %v", err)
	}

	if diff := cmp.Diff(tasks, info.Tasks); diff != "" {
		t.Errorf("Info() tasks (-want +got):\n%s", diff)
	}
}

func TestHostLeavesTasksOutWithoutAReader(t *testing.T) {
	info, err := Host{}.Info(t.Context())
	if err != nil {
		t.Fatalf("Info() failed: %v", err)
	}

	if info.Tasks != nil {
		t.Errorf("Info() tasks = %+v, want absent", info.Tasks)
	}
}
