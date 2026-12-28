package missions

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"slices"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/activity"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/files"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/harness"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/mailbox"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const (
	defaultTimeout      = 30 * time.Second
	defaultInterval     = time.Minute
	defaultTick         = 5 * time.Second
	defaultRejectedWait = 10 * time.Minute
)

const redactedSnapshotProblem = "the snapshot could not be read once the environment file's values were redacted from it"

// Reporter sends Mission Control the status of each mission running on this
// bench, as the hooks' relay does: for every distinct repository, kind and ID
// among the scope records of sessions still at work it runs
// `flight-rules mission status` in the record's directory, at most once a
// minute, and sends a valid version 1 snapshot as a mission.status message. A
// failed run, an invalid snapshot and a failed send are logged once and
// dropped, since the next snapshot is fresher. It starts nothing while the
// claim is not held or while flight-rules is not installed.
//
// For a boxed task run nothing the run wrote reaches the command: it runs for
// the assigned mission in the owner's clone, and the run's records, which are
// not read, say only that a mission is on.
type Reporter struct {
	// Runner finds flight-rules and gives it its environment.
	Runner harness.ExecRunner

	// Records is the folder the hooks write scope records into.
	Records string

	// Files reads Records. Nil means files.Host.
	Files files.FS

	// Assigned answers the mission the task run of these folders was given. Nil,
	// or a run on the host, means the records say which missions run.
	Assigned func() (Assignment, error)

	// Sessions says which sessions are still at work.
	Sessions *activity.Tracker

	// Holding is the single-sender claim; the Reporter acts only while it is held.
	Holding *mailbox.Holding

	// Send delivers one message to Mission Control.
	Send func(ctx context.Context, message standards.MissionStatusV1) error

	// Out receives each problem once, and RelayLog does too when set.
	Out      io.Writer
	RelayLog func(now time.Time, format string, args ...any)

	// EnvFilePath is the opt-in environment file whose variables go to the
	// `flight-rules mission status` command and nowhere else. Empty means none.
	EnvFilePath string

	// EnvFileOwner is the user ID that must own the environment file, which
	// is the daemon's own effective user ID. The zero value accepts only a
	// file owned by root.
	EnvFileOwner int

	// Timeout is how long one command runs. Default 30 seconds.
	Timeout time.Duration

	// Interval is the least time between two runs for one scope. Default a minute.
	Interval time.Duration

	// Tick is how often the Reporter looks for scopes that are due. Default 5 seconds.
	Tick time.Duration

	// RejectedWait is how long sending pauses after Dash refuses the key. Default ten minutes.
	RejectedWait time.Duration

	// Now is the current time. A nil Now means time.Now.
	Now func() time.Time

	envFile  envFile
	lastRun  map[scope]time.Time
	failing  map[scope]bool
	rejected bool
	resumeAt time.Time
	noClone  bool
}

// Run reports until ctx ends, which is not an error.
func (r *Reporter) Run(ctx context.Context) {
	r.lastRun = map[scope]time.Time{}
	r.failing = map[scope]bool{}

	for {
		if r.Holding.Held() {
			r.pass(ctx)
		}
		if !r.sleep(ctx) {
			return
		}
	}
}

func (r *Reporter) sleep(ctx context.Context) bool {
	timer := time.NewTimer(orDefault(r.Tick, defaultTick))
	defer timer.Stop()

	select {
	case <-ctx.Done():
	case <-timer.C:
	case <-r.Holding.Wake():
	}
	return ctx.Err() == nil
}

func (r *Reporter) pass(ctx context.Context) {
	assigned, err := assignment(r.Assigned)
	if err != nil {
		return
	}
	environment := newStatusEnvironment(r.Runner.Environ(), r.envFile.read(r.EnvFilePath, r.EnvFileOwner, r.log))
	finder := r.Runner
	if environment.SearchPath != "" {
		finder.Path = environment.SearchPath
	}
	path, err := finder.Locate(program)
	if err != nil {
		return
	}

	for _, record := range r.dueRecords(r.records(assigned)) {
		if ctx.Err() != nil || !r.Holding.Held() {
			return
		}
		r.report(ctx, environment, path, record)
	}
}

// records are what says which missions run: the records in the folder, or for a
// boxed run its assigned mission while the folder holds any record.
func (r *Reporter) records(assigned Assignment) []Record {
	if !assigned.Boxed {
		return ReadRecordsIn(files.Or(r.Files), r.Records)
	}
	if assigned.ID == "" || !hasRecords(files.Or(r.Files), r.Records) {
		return nil
	}
	if info, err := os.Stat(assigned.Clone); !filepath.IsAbs(assigned.Clone) || err != nil || !info.IsDir() {
		if !r.noClone {
			r.log("mission status for %s %s not reported: the bench has no clone to report it from", assigned.Kind, assigned.ID)
		}
		r.noClone = true
		return nil
	}
	return slices.DeleteFunc(assigned.records(assigned.Clone), func(record Record) bool { return !record.usable() })
}

// dueRecords picks one record for each scope that has a session at work and
// has not been run for an interval, the one whose mission started last.
func (r *Reporter) dueRecords(records []Record) []Record {
	var current []Record
	for _, record := range records {
		if r.Sessions.Seen(record.Harness, record.SessionID) {
			current = append(current, record)
		}
	}
	slices.SortStableFunc(current, func(a, b Record) int { return b.startedAt().Compare(a.startedAt()) })

	now := r.now()
	seen := map[scope]bool{}
	var due []Record
	for _, record := range current {
		key := record.scope()
		if seen[key] {
			continue
		}
		seen[key] = true

		if last, ok := r.lastRun[key]; !ok || now.Sub(last) >= orDefault(r.Interval, defaultInterval) {
			due = append(due, record)
		}
	}

	for key := range r.lastRun {
		if !seen[key] {
			delete(r.lastRun, key)
			delete(r.failing, key)
		}
	}
	return due
}

func (r *Reporter) report(ctx context.Context, environment statusEnvironment, path string, record Record) {
	if r.now().Before(r.resumeAt) {
		return
	}

	key := record.scope()
	r.lastRun[key] = r.now()

	result := runStatus(ctx, environment, path, record, orDefault(r.Timeout, defaultTimeout))
	if ctx.Err() != nil {
		return
	}
	if result.Problem != "" {
		r.fail(key, record, result, result.Problem)
		return
	}

	message, err := envelope(record, result.Stdout, r.now())
	if err != nil {
		if result.Redacted {
			r.fail(key, record, result, redactedSnapshotProblem+exitNote(result))
			return
		}
		r.fail(key, record, result, err.Error()+exitNote(result))
		return
	}

	err = r.Send(ctx, message)
	if ctx.Err() != nil {
		return
	}
	switch {
	case errors.Is(err, dash.ErrKeyRejected):
		if !r.rejected {
			r.log("Dash rejected the bench key, reporting mission status again later: %v", err)
		}
		r.rejected = true
		r.resumeAt = r.now().Add(orDefault(r.RejectedWait, defaultRejectedWait))
	case err != nil:
		r.fail(key, record, ran{}, fmt.Sprintf("could not send it to Dash: %v", err))
	default:
		r.rejected = false
		delete(r.failing, key)
	}
}

func exitNote(result ran) string {
	if result.ExitStatus == nil || *result.ExitStatus == 0 {
		return ""
	}
	return fmt.Sprintf(" (exit status %d)", *result.ExitStatus)
}

func (r *Reporter) fail(key scope, record Record, result ran, problem string) {
	if r.failing[key] {
		return
	}
	r.failing[key] = true

	message := fmt.Sprintf("mission status for %s %s in %s not reported: %s", key.kind, key.id, record.Cwd, problem)
	if tail := stderrTail(result.Stderr); tail != "" {
		message += "; stderr: " + tail
	}
	r.log("%s", message)
}

func (r *Reporter) log(format string, args ...any) {
	if r.Out != nil {
		_, _ = fmt.Fprintf(r.Out, format+"\n", args...)
	}
	if r.RelayLog != nil {
		r.RelayLog(r.now(), format, args...)
	}
}

func (r *Reporter) now() time.Time {
	if r.Now == nil {
		return time.Now()
	}
	return r.Now()
}

func orDefault(value, fallback time.Duration) time.Duration {
	if value == 0 {
		return fallback
	}
	return value
}
