package missions

import (
	"io/fs"
	"slices"
	"strings"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/files"
)

// harnessOfRuns is the harness a task run's sessions work in, which the daemon
// starts itself.
const harnessOfRuns = "claude-code"

// Assignment is the mission a task run was given, and whether the run works in
// a container. A boxed run writes its own scope records, so its mission's notes
// and status are worked from this alone. A run on the host is worked from its
// records.
type Assignment struct {
	Boxed bool

	// Sessions are the sessions bound to the run.
	Sessions []string

	// Kind and ID name the assigned mission, both empty when there is none.
	Kind string
	ID   string

	// Repository is the task's repository, when it has one.
	Repository string

	// Clone is the owner's clone of the repository, empty when the bench has
	// none for the task.
	Clone string
}

// records are the assigned mission as one scope record for each bound session,
// with cwd as where each stands.
func (a Assignment) records(cwd string) []Record {
	if a.ID == "" {
		return nil
	}
	records := make([]Record, 0, len(a.Sessions))
	for _, session := range slices.Backward(a.Sessions) {
		records = append(records, Record{
			SessionID: session, Harness: harnessOfRuns, Kind: a.Kind, ID: a.ID, Cwd: cwd,
			Repository: a.Repository,
		})
	}
	return records
}

// assignment answers what assigned does, and a run on the host when it is nil.
func assignment(assigned func() (Assignment, error)) (Assignment, error) {
	if assigned == nil {
		return Assignment{}, nil
	}
	return assigned()
}

// hasRecords says whether the folder holds a scope record, which is all a boxed
// run's records are asked. None is read.
func hasRecords(from files.FS, dir string) bool {
	entries, err := from.ReadDir(dir)
	return err == nil && slices.ContainsFunc(entries, func(entry fs.DirEntry) bool {
		return !strings.HasPrefix(entry.Name(), ".") && strings.HasSuffix(entry.Name(), ".json")
	})
}
