package machine

import (
	"context"
	"fmt"
	"sync"
	"time"

	"github.com/shirou/gopsutil/v4/process"

	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const maxWatched = 256

// Watcher reports how the processes on a watch list are doing. It reports
// counts and totals by name only: never process ids or command lines, which
// can hold secrets.
type Watcher struct {
	// Now is the clock the processor use is measured against. A nil Now means time.Now.
	Now func() time.Time

	mu       sync.Mutex
	lastSeen map[int32]cpuReading
}

type cpuReading struct {
	busySeconds float64
	at          time.Time
}

// Watch answers one entry for each distinct name in names, up to the limit a
// message holds. A process is matched by its exact name. Processor use is
// measured since the previous call, so a process first seen now reports none
// until the next one.
func (w *Watcher) Watch(ctx context.Context, names []string) (standards.BenchProcessesV1Payload, error) {
	running, err := process.ProcessesWithContext(ctx)
	if err != nil {
		return standards.BenchProcessesV1Payload{}, fmt.Errorf("list the running processes: %w", err)
	}

	now := time.Now
	if w.Now != nil {
		now = w.Now
	}
	at := now()

	totals := newTotals(names)
	seen := map[int32]cpuReading{}
	w.mu.Lock()
	defer w.mu.Unlock()

	for _, candidate := range running {
		name, err := candidate.NameWithContext(ctx)
		if err != nil || !totals.watches(name) {
			continue
		}

		reading, ok := readBusySeconds(ctx, candidate, at)
		memory := 0
		if info, err := candidate.MemoryInfoWithContext(ctx); err == nil {
			memory = int(info.RSS)
		}

		percent := 0.0
		if ok {
			seen[candidate.Pid] = reading
			percent = w.growth(candidate.Pid, reading)
		}
		totals.add(name, percent, memory)
	}

	w.lastSeen = seen
	return totals.payload(), nil
}

func readBusySeconds(ctx context.Context, candidate *process.Process, at time.Time) (cpuReading, bool) {
	times, err := candidate.TimesWithContext(ctx)
	if err != nil {
		return cpuReading{}, false
	}
	return cpuReading{busySeconds: times.User + times.System, at: at}, true
}

// growth is the share of one core a process used since the previous reading,
// or none when it had no previous reading.
func (w *Watcher) growth(pid int32, current cpuReading) float64 {
	previous, ok := w.lastSeen[pid]
	if !ok || !current.at.After(previous.at) {
		return 0
	}
	busy := current.busySeconds - previous.busySeconds
	if busy < 0 {
		return 0
	}
	return busy / current.at.Sub(previous.at).Seconds() * 100
}
