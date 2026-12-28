package heartbeats

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/filelease"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/files"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/runscope"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// deliverAll sends every session's unacknowledged outbox lines, a batch at a
// time and in order, and moves each session's cursor past a batch only once
// Dash has answered for it. It returns the first error that stops a session,
// leaving that session's lines in the outbox to be sent again. In a task run's
// outbox the sessions after that one are still sent, since an agent can leave
// a file there that never can be.
func (f *Forwarder) deliverAll(ctx context.Context) error {
	stems, scope, err := f.outboxStems()
	if err != nil {
		return err
	}
	var failed error
	for _, stem := range stems {
		err := f.deliverSession(ctx, stem, scope)
		if err == nil {
			continue
		}
		if failed == nil {
			failed = fmt.Errorf("session %s: %w", stem, err)
		}
		if f.Dir.Files == nil || ctx.Err() != nil {
			break
		}
	}
	if failed != nil {
		return failed
	}
	return f.forgetCursorsWithoutOutbox()
}

func (f *Forwarder) deliverSession(ctx context.Context, stem string, scope runscope.Scope) error {
	cursor := f.Dir.loadCursor(stem)

	for {
		next, err := readBatch(f.Dir.files(), f.Dir.outboxFile(stem), cursor)
		if f.Dir.passedOverLink(stem, err) {
			return nil
		}
		if err != nil {
			return err
		}
		if next == nil {
			return nil
		}
		if next.endOffset == next.startOffset {
			break
		}
		if next.admit(scope); next.refused > 0 {
			f.Dir.Gate.Refuse(f.Dir.outboxFile(stem))
		}

		if err := f.send(ctx, stem, next); err != nil {
			return err
		}
		readWith := cursor
		cursor = cursor.advance(next)

		saved, err := f.saveCursorIfOutboxUnchanged(ctx, stem, readWith, cursor, next)
		if err != nil || !saved {
			return err
		}
	}

	f.removeIfFinished(ctx, stem, cursor)
	return nil
}

// send delivers the batch's lines, then logs any Dash refused and any that were not JSON.
func (f *Forwarder) send(ctx context.Context, stem string, sent *batch) error {
	outbox := f.Dir.outboxFile(stem)
	var results []dash.HeartbeatResult

	if len(sent.entries) > 0 {
		lines := make([]json.RawMessage, len(sent.entries))
		for i, e := range sent.entries {
			lines[i] = e.line
		}

		var err error
		if results, err = f.Send(ctx, lines); err != nil {
			return err
		}
	}

	now := time.Now()
	for i, result := range results {
		if result.Outcome != dash.OutcomeInvalid {
			continue
		}
		f.logRelay(now, "Dash refused a heartbeat from %s%s: %s", outbox, seqLabel(sent.entries[i].seq), describeIssues(result.Issues))
	}
	for _, offset := range sent.unreadableOffsets {
		if f.Dir.Files != nil && f.alreadyPassedOver(stem) {
			break
		}
		f.logRelay(now, "outbox line at byte %d of %s is not JSON and was passed over", offset, outbox)
	}
	return nil
}

// alreadyPassedOver is false the first time it is asked about a session. An
// agent can fill a task run's outbox with what is not JSON, so only the first
// such line of each file is logged.
func (f *Forwarder) alreadyPassedOver(stem string) bool {
	if _, passed := f.passedOver[stem]; passed {
		return true
	}
	if f.passedOver == nil {
		f.passedOver = map[string]struct{}{}
	}
	f.passedOver[stem] = struct{}{}
	return false
}

func (f *Forwarder) logRelay(now time.Time, format string, args ...any) {
	if f.RelayLog != nil {
		f.RelayLog(now, format, args...)
		return
	}
	f.Dir.WriteRelayLog(now, format, args...)
}

// Waiting lists the outbox files holding a complete line Mission Control has
// not acknowledged. Lines the Gate refuses do not count.
func (d Dir) Waiting() ([]string, error) {
	stems, scope, err := (&Forwarder{Dir: d}).outboxStems()
	if err != nil {
		return nil, err
	}
	var waiting []string
	var problems []error
	for _, stem := range stems {
		next, err := readBatch(d.files(), d.outboxFile(stem), d.loadCursor(stem))
		if d.passedOverLink(stem, err) {
			continue
		}
		if err != nil {
			problems = append(problems, fmt.Errorf("session %s: %w", stem, err))
			continue
		}
		if next == nil || next.endOffset == next.startOffset {
			continue
		}
		if next.admit(scope); next.refused > 0 {
			d.Gate.Refuse(d.outboxFile(stem))
		}
		if !next.onlyRefused() {
			waiting = append(waiting, d.outboxFile(stem))
		}
	}
	return waiting, errors.Join(problems...)
}

// Unsent is how many bytes of the outbox files Mission Control has not
// acknowledged, leaving out what cannot be looked into.
func (d Dir) Unsent() int64 {
	stems, _, err := (&Forwarder{Dir: d}).outboxStems()
	if err != nil {
		return 0
	}
	total := int64(0)
	for _, stem := range stems {
		info, err := d.files().Stat(d.outboxFile(stem))
		if err != nil {
			continue
		}
		total += info.Size()
		if cursor := d.loadCursor(stem); cursor.Inode == inodeOf(info) && cursor.Offset <= info.Size() {
			total -= cursor.Offset
		}
	}
	return total
}

func seqLabel(seq *int64) string {
	if seq == nil {
		return ""
	}
	return fmt.Sprintf(" (seq %d)", *seq)
}

func describeIssues(issues []dash.HeartbeatIssue) string {
	parts := make([]string, len(issues))
	for i, issue := range issues {
		parts[i] = issue.Path + " " + issue.Message
	}
	return strings.Join(parts, "; ")
}

// saveCursorIfOutboxUnchanged saves the cursor under the session's lock, only
// while the outbox still exists with the inode of the batch just sent, is at
// least as long as the batch, and the stored cursor is still the one the batch
// was read with. The hooks delete an outbox and its cursor under that lock, so
// a cursor for a deleted outbox is never written back, and a batch read with a
// cursor that has since been removed is dropped to be read again. It reports
// false, saving nothing, when any of those no longer holds.
func (f *Forwarder) saveCursorIfOutboxUnchanged(ctx context.Context, stem string, readWith, cursor Cursor, sent *batch) (bool, error) {
	if err := f.Dir.files().MkdirAll(f.Dir.Sessions(), 0o755); err != nil {
		return false, fmt.Errorf("create sessions directory: %w", err)
	}

	saved := false
	err := filelease.Lock{Path: f.Dir.sessionLock(stem), Files: f.Dir.Files}.Hold(ctx, func() error {
		info, err := f.Dir.files().Stat(f.Dir.outboxFile(stem))
		if err != nil || inodeOf(info) != sent.inode || info.Size() < sent.endOffset {
			return nil
		}
		if !f.Dir.loadCursor(stem).same(readWith) {
			return nil
		}
		if err := f.Dir.saveCursor(stem, cursor); err != nil {
			return err
		}
		saved = true
		return nil
	})
	return saved, err
}

// removeIfFinished deletes the session's outbox and cursor when the session
// has ended and every line is delivered. It holds the session's own lock, the
// one the hooks append under, so a resumed session can't add a line between
// the check and the delete.
func (f *Forwarder) removeIfFinished(ctx context.Context, stem string, cursor Cursor) {
	if !f.Dir.sessionHasEnded(stem) {
		return
	}

	err := filelease.Lock{Path: f.Dir.sessionLock(stem), Files: f.Dir.Files}.Hold(ctx, func() error {
		info, err := f.Dir.files().Stat(f.Dir.outboxFile(stem))
		delivered := err == nil && inodeOf(info) == cursor.Inode && info.Size() == cursor.Offset
		if !delivered || !f.Dir.sessionHasEnded(stem) {
			return nil
		}

		if err := f.Dir.files().Remove(f.Dir.outboxFile(stem)); err != nil && !errors.Is(err, fs.ErrNotExist) {
			return fmt.Errorf("remove outbox: %w", err)
		}
		return f.Dir.removeCursor(stem)
	})
	if err != nil && ctx.Err() == nil {
		f.logRelay(time.Now(), "could not clean up the finished session %s: %v", stem, err)
	}
}

func (d Dir) sessionHasEnded(stem string) bool {
	raw, err := d.files().ReadFile(d.sessionState(stem))
	if err != nil {
		return false
	}
	var state struct {
		Ended bool `json:"ended"`
	}
	return json.Unmarshal(raw, &state) == nil && state.Ended
}

// forgetCursorsWithoutOutbox drops cursors whose outbox the hooks' retention
// deleted, so a session resumed later starts its new file from the top.
func (f *Forwarder) forgetCursorsWithoutOutbox() error {
	live, _, err := f.outboxStems()
	if err != nil {
		return err
	}
	entries, err := f.Dir.files().ReadDir(f.Dir.Cursors())
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("list cursors: %w", err)
	}

	for _, entry := range entries {
		stem, isCursor := strings.CutSuffix(entry.Name(), ".json")
		if isCursor && !slices.Contains(live, stem) {
			if err := f.Dir.removeCursor(stem); err != nil {
				return err
			}
		}
	}
	return nil
}

// outboxStems lists the sessions with an outbox file the Gate lets the sender
// look into, and answers the scope it listed by. With a Gate, a link in place of
// the outbox is passed over.
func (f *Forwarder) outboxStems() ([]string, runscope.Scope, error) {
	scope, err := f.Dir.Gate.Scope()
	if err != nil {
		return nil, scope, fmt.Errorf("read the run's sessions: %w", err)
	}
	entries, err := f.Dir.files().ReadDir(f.Dir.Outbox())
	if errors.Is(err, fs.ErrNotExist) {
		return nil, scope, nil
	}
	if f.Dir.Gate != nil && errors.Is(err, files.ErrLinked) {
		f.Dir.Gate.PassOverLink(fmt.Sprintf("the outbox %q", f.Dir.Outbox()))
		return nil, scope, nil
	}
	if err != nil {
		return nil, scope, fmt.Errorf("list outbox: %w", err)
	}

	var stems []string
	for _, entry := range entries {
		stem, isOutbox := strings.CutSuffix(entry.Name(), ".jsonl")
		switch {
		case !isOutbox:
		case !scope.HasStem(stem):
			if !scope.Waiting() {
				f.Dir.Gate.Refuse(f.Dir.outboxFile(stem))
			}
		default:
			stems = append(stems, stem)
		}
	}
	return stems, scope, nil
}

// passedOverLink says whether err is a link that the Gate was told of, so the
// session's outbox is left alone and holds back nothing. With no Gate a link is
// an error like any other.
func (d Dir) passedOverLink(stem string, err error) bool {
	if d.Gate == nil || !errors.Is(err, files.ErrLinked) {
		return false
	}
	name := stem
	if standards.SessionStem(stem) != stem {
		name = strconv.Quote(stem)
	}
	d.Gate.PassOverLink("the outbox of session " + name)
	return true
}
