// Package missions reports the status of the flight-rules missions running on
// this bench to Mission Control, and keeps a local copy of each running
// mission's memory for agents to read, for the bench daemon while it is the
// bench's single sender. It follows the same rules as the hooks' relay: the
// scope comes from the records the hooks write, never from flight-rules' own
// files, and a bench without flight-rules reports nothing.
package missions

import (
	"encoding/json"
	"path/filepath"
	"strings"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/files"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// Record is the mission scope a session is running, as the hooks wrote it to
// missions/<sessionId>.json.
type Record struct {
	SessionID  string `json:"sessionId"`
	Harness    string `json:"harness"`
	Kind       string `json:"kind"`
	ID         string `json:"id"`
	Cwd        string `json:"cwd"`
	Repository string `json:"repository"`
	StartedAt  string `json:"startedAt"`
}

// scope is what a snapshot is taken over: one mission in one repository. A
// record without a repository stands in its working directory, as the relay does.
type scope struct {
	repository string
	kind       string
	id         string
}

func (r Record) scope() scope {
	repository := r.Repository
	if repository == "" {
		repository = r.Cwd
	}
	return scope{repository: repository, kind: r.Kind, id: r.ID}
}

func (r Record) startedAt() time.Time {
	started, err := time.Parse(time.RFC3339, r.StartedAt)
	if err != nil {
		return time.Time{}
	}
	return started
}

func (r Record) usable() bool {
	return r.SessionID != "" && r.Harness != "" && r.ID != "" && filepath.IsAbs(r.Cwd) &&
		(standards.MissionStatusV1PayloadScopeKind(r.Kind) == standards.MissionStatusV1PayloadScopeKindEpic ||
			standards.MissionStatusV1PayloadScopeKind(r.Kind) == standards.MissionStatusV1PayloadScopeKindInitiative)
}

// ReadRecords reads the scope records in dir. It skips temporary files, files
// that do not parse and records that lack what a report needs, so a record
// half-understood never starts a command. A missing folder holds none.
func ReadRecords(dir string) []Record {
	return ReadRecordsIn(files.Host{}, dir)
}

// ReadRecordsIn is ReadRecords of a folder read through from.
func ReadRecordsIn(from files.FS, dir string) []Record {
	entries, err := from.ReadDir(dir)
	if err != nil {
		return nil
	}

	var records []Record
	for _, entry := range entries {
		name := entry.Name()
		if entry.IsDir() || strings.HasPrefix(name, ".") || !strings.HasSuffix(name, ".json") {
			continue
		}

		raw, err := from.ReadFile(filepath.Join(dir, name))
		if err != nil {
			continue
		}
		var record Record
		if json.Unmarshal(raw, &record) != nil || !record.usable() {
			continue
		}
		records = append(records, record)
	}
	return records
}
