package mailbox

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"path/filepath"
	"strings"
	"syscall"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/files"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/runscope"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const (
	maxBatch = 100

	// maxRunBatchBytes bounds what is held of a task run's envelopes at once.
	// An envelope larger than what is left of it starts the next batch.
	maxRunBatchBytes = 4 << 20
)

var errNotJSON = errors.New("not valid JSON")

// envelopeFile is one outbox file read and ready to send.
type envelopeFile struct {
	path string
	raw  json.RawMessage
}

// deliverAll sends every session's outbox files, at most maxBatch envelopes to
// a request, and from a task run no more bytes than maxRunBatchBytes, in order
// of session folder then file name, and deletes a file only once Dash has
// answered for its envelope. It returns the first error that stops it, leaving
// that batch's files in place to be sent again. sent is whether Dash accepted a
// request, which a pass with nothing to send never makes. ignored holds the
// files that could not be set aside, which are skipped. An envelope the Gate
// refuses stays where it is. Once ctx is done no further file is read, and the
// error is ctx's.
func (f *Forwarder) deliverAll(ctx context.Context, ignored map[string]struct{}) (sent bool, err error) {
	paths, scope, err := f.outboxFiles(ignored)
	if err != nil {
		return false, err
	}

	var batch []envelopeFile
	size := 0
	send := func() error {
		if err := f.deliver(ctx, batch, ignored); err != nil {
			return err
		}
		sent, batch, size = true, nil, 0
		return nil
	}
	for _, path := range paths {
		if err := ctx.Err(); err != nil {
			return sent, err
		}
		raw, ready := f.readEnvelope(path, ignored)
		if !ready {
			continue
		}
		if !scope.AdmitsEnvelope(raw) {
			f.Gate.Refuse(path)
			continue
		}
		if scope.MisfiledNote(raw) {
			f.dropMisfiledNote(envelopeFile{path: path, raw: raw})
			continue
		}

		if f.Files != nil && len(batch) > 0 && size+len(raw) > maxRunBatchBytes {
			if err := send(); err != nil {
				return sent, err
			}
		}
		batch, size = append(batch, envelopeFile{path: path, raw: raw}), size+len(raw)
		if len(batch) < maxBatch {
			continue
		}
		if err := send(); err != nil {
			return sent, err
		}
	}
	if len(batch) == 0 {
		return sent, nil
	}
	if err := f.deliver(ctx, batch, ignored); err != nil {
		return sent, err
	}
	return true, nil
}

// dropMisfiledNote answers a note for a mission that is not the run's, so that
// whoever sent it learns at once: the refusal record is written, and only then
// is the file deleted. A file whose record cannot be written stays, to be tried
// again, and is logged once.
func (f *Forwarder) dropMisfiledNote(file envelopeFile) {
	issue := dash.HeartbeatIssue{Path: "payload.scope", Message: "a task in a container files notes only for the mission it was assigned"}
	if err := f.refuseNoteOrReport(file, "other-mission", []dash.HeartbeatIssue{issue}); err != nil {
		f.holdUnrecorded(file.path, err)
		return
	}
	delete(f.unrecorded, file.path)
	f.logRelay("not sending the note in %s, which is not for the run's mission", file.path)
	if err := f.files().Remove(file.path); err != nil && !errors.Is(err, fs.ErrNotExist) {
		f.logRelay("delete the refused %s: %v", file.path, err)
	}
}

// readEnvelope reads one outbox file through the Masker, and is false when there
// is nothing to send from it on this pass. A file that could not be masked keeps
// its name, to be tried again on the next pass, and is logged once. A file that
// cannot be read or is not JSON is set aside.
func (f *Forwarder) readEnvelope(path string, ignored map[string]struct{}) (json.RawMessage, bool) {
	raw, err := f.Masker.read(f.files(), path)
	if errors.Is(err, errMaskFailed) {
		f.holdUnmasked(path, err)
		return nil, false
	}
	delete(f.unmasked, path)

	if errors.Is(err, fs.ErrNotExist) {
		return nil, false
	}
	if errors.Is(err, errContentLeft) {
		f.logRelay("%v", err)
		err = nil
	}
	if err == nil && !json.Valid(raw) {
		err = errNotJSON
	}
	if err != nil {
		f.setAside(path, err, ignored)
		return nil, false
	}
	return raw, true
}

func (f *Forwarder) skipUnlisted(outbox string, cause error) {
	if _, logged := f.unlisted[outbox]; logged {
		return
	}
	if f.unlisted == nil {
		f.unlisted = map[string]struct{}{}
	}
	f.unlisted[outbox] = struct{}{}
	f.logRelay("passed over the outbox %s: %v", outbox, cause)
}

func (f *Forwarder) holdUnrecorded(path string, cause error) {
	if _, logged := f.unrecorded[path]; logged {
		return
	}
	if f.unrecorded == nil {
		f.unrecorded = map[string]struct{}{}
	}
	f.unrecorded[path] = struct{}{}
	f.logRelay("keeping the note in %s, which is not for the run's mission: %v", path, cause)
}

func (f *Forwarder) holdUnmasked(path string, cause error) {
	if _, logged := f.unmasked[path]; logged {
		return
	}
	if f.unmasked == nil {
		f.unmasked = map[string]struct{}{}
	}
	f.unmasked[path] = struct{}{}
	f.logRelay("keeping the mailbox file unsent and retrying: %v", cause)
}

// outboxFiles lists the complete outbox files in order. Writers build a file
// under a dot-name and rename it into place, so dot-names and names not ending
// in .json are not envelopes yet or are files set aside. It answers the scope it
// listed by, and lists only the session folders that scope may look into. In a
// task run's root, a link in place of a session folder, an outbox or an outbox
// file is passed over.
func (f *Forwarder) outboxFiles(ignored map[string]struct{}) ([]string, runscope.Scope, error) {
	scope, err := f.Gate.Scope()
	if err != nil {
		return nil, scope, fmt.Errorf("read the run's sessions: %w", err)
	}
	sessions, err := f.files().ReadDir(f.Root)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, scope, nil
	}
	if err != nil {
		return nil, scope, fmt.Errorf("list mailbox sessions: %w", err)
	}

	var paths []string
	readers := filepath.Base(standards.ReadersDirectory(f.Root))
	for _, session := range sessions {
		outbox := filepath.Join(f.Root, session.Name(), "outbox")
		if !scope.HasStem(session.Name()) {
			if !scope.Waiting() && !strings.HasPrefix(session.Name(), ".") && session.Name() != readers && (session.IsDir() || session.Type()&fs.ModeSymlink != 0) {
				f.Gate.Refuse(filepath.Join(f.Root, session.Name()))
			}
			continue
		}
		entries, err := f.files().ReadDir(outbox)
		if errors.Is(err, fs.ErrNotExist) || errors.Is(err, syscall.ENOTDIR) {
			continue
		}
		if errors.Is(err, files.ErrLinked) {
			f.Gate.PassOverLink(fmt.Sprintf("the outbox %q", outbox))
			continue
		}
		if err != nil && f.Files != nil {
			f.skipUnlisted(outbox, err)
			continue
		}
		if err != nil {
			return nil, scope, fmt.Errorf("list %s: %w", outbox, err)
		}
		for _, entry := range entries {
			name := entry.Name()
			if strings.HasPrefix(name, ".") || !strings.HasSuffix(name, ".json") {
				continue
			}
			path := filepath.Join(outbox, name)
			if f.Files != nil && entry.Type()&fs.ModeSymlink != 0 {
				f.Gate.PassOverLink(fmt.Sprintf("the outbox file %q", path))
				continue
			}
			if _, skip := ignored[path]; !skip {
				paths = append(paths, path)
			}
		}
	}
	return paths, scope, nil
}

// deliver sends one batch and deletes the files Dash answered for, logging the
// envelopes it refused; a refused agent.question is also answered in its
// session's inbox, so the agent waiting on it stops waiting, and a refused
// agent.artifact leaves its reason in a record (see refuseArtifact).
//
// When Dash says the batch is too large it sends the envelopes one at a time,
// and sets aside one that is too large on its own, so the envelopes batched
// with it are not held up. When Dash answers 409 for the batch, because one
// envelope needs content that never arrived, it also sends them one at a time
// (see deliverKeepingMissing).
func (f *Forwarder) deliver(ctx context.Context, batch []envelopeFile, ignored map[string]struct{}) error {
	err := f.deliverBatch(ctx, batch, ignored)
	switch {
	case dash.TooLarge(err) && len(batch) == 1:
		f.setAsideOversized(batch[0], err, ignored)
		return nil
	case dash.TooLarge(err):
		return f.deliverEach(ctx, batch, ignored)
	case dash.ContentMissing(err) && len(batch) > 1:
		return f.deliverKeepingMissing(ctx, batch, ignored)
	case dash.ContentMissing(err):
		return f.refuseIfArtifactGone(batch[0], err, ignored)
	}
	return err
}

// refuseIfArtifactGone handles an envelope Dash answered 409 for on its own.
// Only the artifacts that 409 names are known to be missing from Dash. One it
// holds at an earlier accepted version is not among them. When a missing one
// was rejected here and nothing waiting will replace it, the question is
// refused and set aside. Otherwise the 409 stands and the file is tried again.
func (f *Forwarder) refuseIfArtifactGone(file envelopeFile, cause error, ignored map[string]struct{}) error {
	if f.refuseGoneArtifacts(file, dash.MissingArtifacts(cause), ignored) {
		return nil
	}
	return cause
}

// setAsideOversized answers a question too large for Dash as refused, then sets
// its file aside, whether or not the refusal could be written.
func (f *Forwarder) setAsideOversized(file envelopeFile, cause error, ignored map[string]struct{}) {
	f.refuseOrLog(file, "too-large", nil)
	f.setAside(file.path, cause, ignored)
}

// deliverEach sends the envelopes one at a time and stops at the first error.
func (f *Forwarder) deliverEach(ctx context.Context, batch []envelopeFile, ignored map[string]struct{}) error {
	for _, file := range batch {
		if err := f.deliver(ctx, []envelopeFile{file}, ignored); err != nil {
			return err
		}
	}
	return nil
}

// deliverKeepingMissing sends the envelopes one at a time after Dash answered
// 409 for the batch: the ones that get through are deleted, the one that still
// gets 409 keeps its file, and that error is returned only after the last
// envelope so the next pass tries the kept one again.
func (f *Forwarder) deliverKeepingMissing(ctx context.Context, batch []envelopeFile, ignored map[string]struct{}) error {
	var kept error
	for _, file := range batch {
		err := f.deliver(ctx, []envelopeFile{file}, ignored)
		if err == nil {
			continue
		}
		if !dash.ContentMissing(err) {
			return err
		}
		if kept == nil {
			kept = err
		}
	}
	return kept
}

// deliverBatch uploads the content the batch's artifacts name, sends the batch
// in one request and deletes the files Dash answered for. A 409 means Dash
// lacks content it was told it holds, so what was confirmed is forgotten and
// asked for again on the next pass.
func (f *Forwarder) deliverBatch(ctx context.Context, batch []envelopeFile, ignored map[string]struct{}) error {
	batch, err := f.prepareContent(ctx, batch)
	if err != nil {
		return err
	}
	if len(batch) == 0 {
		return nil
	}

	envelopes := make([]json.RawMessage, len(batch))
	for i, file := range batch {
		envelopes[i] = file.raw
	}

	results, err := f.Send(ctx, envelopes)
	if dash.ContentMissing(err) {
		f.confirmed.forget()
	}
	if err != nil {
		return err
	}

	for i, result := range results {
		if result.Outcome != dash.OutcomeInvalid {
			f.track(batch[i].raw)
			if artifact, ok := readArtifact(batch[i].raw); ok {
				f.forgetRejected(sessionOf(batch[i].path), artifact.artifactID)
				f.deleteRefusalRecord(batch[i], artifact)
			}
		}
	}
	if err := f.Questions.Save(); err != nil {
		return fmt.Errorf("save the open questions: %w", err)
	}

	for i, result := range results {
		if result.Outcome == dash.OutcomeInvalid {
			f.logRelay("Dash refused the mailbox envelope in %s (%s): %s", batch[i].path, result.Reason, describeIssues(result.Issues))
			f.refuseOrLog(batch[i], result.Reason, result.Issues)
		}
		if err := f.files().Remove(batch[i].path); err != nil && !errors.Is(err, fs.ErrNotExist) {
			return fmt.Errorf("delete the acknowledged %s: %w", batch[i].path, err)
		}
	}
	f.releaseContent(batch)
	return nil
}

// track notes an envelope Dash took: a question is now open, an answer the
// agent itself sent settles its question, and an artifact is awaiting its
// verdict. Only envelopes whose ids are UUIDs count, as in the hooks' relay.
// The caller saves the set before it deletes the envelopes' files, so a crash
// in between records them again.
func (f *Forwarder) track(raw json.RawMessage) {
	var envelope struct {
		Kind    string `json:"kind"`
		ID      string `json:"id"`
		Payload struct {
			QuestionID string `json:"questionId"`
		} `json:"payload"`
	}
	if err := json.Unmarshal(raw, &envelope); err != nil {
		return
	}

	switch {
	case envelope.Kind == "agent.question" && dash.IsUUID(envelope.ID):
		f.Questions.Open(envelope.ID)
	case envelope.Kind == "agent.answer" && dash.IsUUID(envelope.Payload.QuestionID):
		f.Questions.Settle(envelope.Payload.QuestionID)
	case envelope.Kind == artifactKind:
		f.awaitVerdictOf(raw)
	}
}

// awaitVerdictOf starts awaiting the verdict of the artifact version raw
// carries, when it names one.
func (f *Forwarder) awaitVerdictOf(raw json.RawMessage) {
	artifact, ok := readArtifact(raw)
	if !ok || !artifact.addressable() {
		return
	}
	f.Questions.AwaitVerdict(VerdictKey(artifact.artifactID, artifact.version))
}

// setAside renames an unreadable, non-JSON or oversized file to a dot-file with a .bad
// suffix, which no later pass lists, and logs the move. When even that fails it
// logs once and ignores the file until the next start.
func (f *Forwarder) setAside(path string, cause error, ignored map[string]struct{}) {
	aside := filepath.Join(filepath.Dir(path), "."+filepath.Base(path)+".bad")
	if err := f.files().Rename(path, aside); err != nil {
		ignored[path] = struct{}{}
		f.logRelay("could not set aside the mailbox file %s (%v) and will ignore it until restart: %v", path, cause, err)
		return
	}
	f.logRelay("set aside the mailbox file %s as %s: %v", path, aside, cause)
}

func describeIssues(issues []dash.HeartbeatIssue) string {
	if len(issues) == 0 {
		return "no further detail"
	}
	parts := make([]string, len(issues))
	for i, issue := range issues {
		parts[i] = issue.Path + " " + issue.Message
	}
	return strings.Join(parts, "; ")
}
