// Package machine reads what this computer is doing: what it is, how much of
// its processor, memory, disks and network are in use, and how the processes
// on a watch list are doing. It reads them without cgo, so the daemon
// cross-builds for every bench it supports.
package machine

import (
	"context"
	"fmt"
	"runtime"
	"strings"

	"github.com/shirou/gopsutil/v4/cpu"
	"github.com/shirou/gopsutil/v4/host"
	"github.com/shirou/gopsutil/v4/mem"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/harness"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const (
	unknown       = "unknown"
	maxHostname   = 256
	maxCPUModel   = 256
	maxOSVersion  = 100
	maxDaemonText = 100
)

// Host describes the bench the daemon runs on.
type Host struct {
	// DaemonVersion is the version of the running daemon, reported with the description.
	DaemonVersion string

	// Tooling reads the bench's plugin versions. Nil leaves them out of the description.
	Tooling ToolingReader

	// Tasks reads whether the bench can run tasks. Nil leaves the tasks field out of the description.
	Tasks TasksReader
}

// TasksReader reads whether the bench can run tasks and the tools it found.
type TasksReader interface {
	Read(ctx context.Context) *standards.BenchInfoV1PayloadTasks
}

// ToolingReader reads the plugin versions installed on the bench.
type ToolingReader interface {
	Read(ctx context.Context) harness.Tooling
}

// Info reads the bench's hostname, operating system, processor and memory.
// A detail the machine will not give is reported as "unknown", so one missing
// detail does not keep Dash from knowing the rest.
func (h Host) Info(ctx context.Context) (standards.BenchInfoV1Payload, error) {
	described, err := host.InfoWithContext(ctx)
	if err != nil {
		return standards.BenchInfoV1Payload{}, fmt.Errorf("read the host description: %w", err)
	}

	memory, err := mem.VirtualMemoryWithContext(ctx)
	if err != nil {
		return standards.BenchInfoV1Payload{}, fmt.Errorf("read the memory size: %w", err)
	}

	info := standards.BenchInfoV1Payload{
		Hostname:         fit(described.Hostname, maxHostname),
		Os:               standards.BenchInfoV1PayloadOs{Name: runtime.GOOS, Version: fit(described.PlatformVersion, maxOSVersion)},
		Architecture:     runtime.GOARCH,
		Cpu:              processor(ctx),
		MemoryTotalBytes: int(memory.Total),
		DaemonVersion:    fit(h.DaemonVersion, maxDaemonText),
	}

	if h.Tooling != nil {
		tooling := h.Tooling.Read(ctx)
		info.Plugins = tooling.Plugins
		if tooling.DashHooksVersion != "" {
			info.DashHooksVersion = &tooling.DashHooksVersion
		}
	}
	if h.Tasks != nil {
		info.Tasks = h.Tasks.Read(ctx)
	}
	return info, nil
}

func processor(ctx context.Context) standards.BenchInfoV1PayloadCpu {
	model := unknown
	if described, err := cpu.InfoWithContext(ctx); err == nil && len(described) > 0 {
		model = fit(described[0].ModelName, maxCPUModel)
	}

	cores, err := cpu.CountsWithContext(ctx, true)
	if err != nil || cores < 1 {
		cores = runtime.NumCPU()
	}
	return standards.BenchInfoV1PayloadCpu{Model: model, Cores: cores}
}

// fit trims text to at most limit bytes without splitting a character, and
// answers "unknown" for text with nothing in it.
func fit(text string, limit int) string {
	text = strings.TrimSpace(text)
	if len(text) > limit {
		text = strings.ToValidUTF8(text[:limit], "")
	}
	if text == "" {
		return unknown
	}
	return text
}
