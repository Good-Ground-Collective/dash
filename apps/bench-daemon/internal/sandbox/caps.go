package sandbox

import (
	"context"
	"fmt"
	"strings"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/settings"
)

const (
	defaultCPUs        = 4
	defaultMemoryBytes = 8 << 30
	defaultPIDs        = 4096

	minCPUs        = 0.1
	minMemoryBytes = 128 << 20
	minPIDs        = 64

	nanosPerCPU = 1e9

	discardedLimit = "discarded"
)

// Caps is what every container of a stack may use at most.
type Caps struct {
	CPUs        float64
	MemoryBytes int64
	PIDs        int64
}

// CapsFrom is the caps of a bench's settings, with 4 CPUs, 8 GiB and 4096
// processes for what they leave out. A value too small to run anything is
// refused, and so is zero, which the engine would read as no cap.
func CapsFrom(set settings.SandboxCaps) (Caps, error) {
	caps := Caps{CPUs: defaultCPUs, MemoryBytes: defaultMemoryBytes, PIDs: defaultPIDs}
	if set.SandboxCPUs != nil {
		caps.CPUs = *set.SandboxCPUs
	}
	if set.SandboxMemoryBytes != nil {
		caps.MemoryBytes = *set.SandboxMemoryBytes
	}
	if set.SandboxPIDs != nil {
		caps.PIDs = *set.SandboxPIDs
	}

	switch {
	case caps.CPUs < minCPUs:
		return Caps{}, fmt.Errorf("sandboxCpus in config.json must be at least %g", minCPUs)
	case caps.MemoryBytes < minMemoryBytes:
		return Caps{}, fmt.Errorf("sandboxMemoryBytes in config.json must be at least %d", minMemoryBytes)
	case caps.PIDs < minPIDs:
		return Caps{}, fmt.Errorf("sandboxPids in config.json must be at least %d", minPIDs)
	}
	return caps, nil
}

// limits is the caps as the engine takes them, with no more CPUs than it has,
// since it refuses a container that asks for more.
func (c Caps) limits(ctx context.Context, engine docker.Engine) (docker.Limits, error) {
	info, err := engine.Info(ctx)
	if err != nil {
		return docker.Limits{}, fmt.Errorf("ask the engine how many CPUs it has: %w", err)
	}
	cpus := c.CPUs
	if info.CPUs > 0 {
		cpus = min(cpus, float64(info.CPUs))
	}
	return docker.Limits{NanoCPUs: int64(cpus * nanosPerCPU), MemoryBytes: c.MemoryBytes, PIDs: c.PIDs}, nil
}

func limitDiscarded(warnings []string) bool {
	for _, warning := range warnings {
		if strings.Contains(strings.ToLower(warning), discardedLimit) {
			return true
		}
	}
	return false
}
