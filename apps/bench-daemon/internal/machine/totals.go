package machine

import (
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

type watchedEntry = standards.BenchProcessesV1PayloadProcessesElem

// totals gathers the instances of each watched name into one entry.
type totals struct {
	order   []string
	entries map[string]*watchedEntry
}

func newTotals(names []string) *totals {
	gathered := &totals{entries: map[string]*watchedEntry{}}
	for _, name := range names {
		if _, listed := gathered.entries[name]; listed || name == "" || len(gathered.order) == maxWatched {
			continue
		}
		gathered.order = append(gathered.order, name)
		gathered.entries[name] = &watchedEntry{Name: name}
	}
	return gathered
}

func (t *totals) watches(name string) bool {
	_, listed := t.entries[name]
	return listed
}

func (t *totals) add(name string, cpuPercent float64, memoryBytes int) {
	entry := t.entries[name]
	entry.Instances++
	entry.Running = true
	entry.CpuPercent += cpuPercent
	entry.MemoryBytes += memoryBytes
}

func (t *totals) payload() standards.BenchProcessesV1Payload {
	processes := make([]watchedEntry, 0, len(t.order))
	for _, name := range t.order {
		processes = append(processes, *t.entries[name])
	}
	return standards.BenchProcessesV1Payload{Processes: processes}
}
