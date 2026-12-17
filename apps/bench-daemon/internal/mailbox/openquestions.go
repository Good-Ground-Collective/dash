package mailbox

import (
	"encoding/json"
	"fmt"
	"os"
	"slices"
	"sync"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/atomicfile"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
)

const openQuestionsMode = 0o600

const (
	// awaitTimeout is how long the hooks' await command is asked to wait for an
	// answer before the agent gives up on it.
	awaitTimeout = time.Hour

	// awaitMargin is the extra time a question stays open after awaitTimeout,
	// so an answer that lands as the agent gives up is still brought back.
	awaitMargin = 5 * time.Minute

	// openQuestionLifetime is how long a question stays open without an answer:
	// past it no agent can still be waiting.
	openQuestionLifetime = awaitTimeout + awaitMargin
)

// verdictLifetime is how long an artifact is awaited for its verdict. Most
// verdicts take seconds, so waiting any longer would mean asking quickly for
// an hour after one verdict was lost. A verdict that comes later is still
// written and acknowledged like any other.
const verdictLifetime = 2 * time.Minute

// settledMemory is how many settled question ids are remembered; the oldest
// is forgotten first.
const settledMemory = 1024

// OpenQuestions is the questions the sender has delivered to Dash whose answer
// is not yet written, the questions whose answer is written but not yet
// acknowledged to Dash, and the artifact versions delivered to Dash whose
// verdict has not arrived. It is kept in the file the hooks' relay keeps, as
// {"questionIds": [...], "pendingAckIds": [...], "openedAtMs": {"<id>": <epoch
// ms>}, "awaitingVerdicts": {"<artifactId>.v<version>": <epoch ms>}}, so
// whichever sender runs next carries on from the other. A question with no
// openedAtMs entry, as in a file written before they were kept, counts as
// opened when the file was loaded. awaitingVerdicts is left out while no
// verdict is awaited, and a sender that predates it ignores it, which only
// gives that sender's own pace.
//
// A question still open after the await timeout plus a margin is dropped by
// Expire, as no agent is still waiting for it; an answer that arrives for it
// afterwards is written and acknowledged like any other. An artifact version
// is dropped by Expire once it has been awaited for verdictLifetime, and a
// verdict that arrives for it afterwards is written and acknowledged like any
// other.
//
// The ids and verdict keys settled in this process are also remembered, up to
// settledMemory of them, so a delivery that completes after its answer or
// verdict was dealt with does not open it again. That memory is not kept in the
// file and does not survive a restart: a question delivered late after a
// restart can still open and then stay open, since Dash no longer returns an
// acknowledged answer.
//
// It is safe for concurrent use, and a nil *OpenQuestions holds nothing and
// ignores every change.
type OpenQuestions struct {
	// Path is the file the set is kept in.
	Path string

	// Now is the current time. A nil Now means time.Now.
	Now func() time.Time

	mu            sync.Mutex
	ids           []string
	opened        map[string]time.Time
	pending       []string
	settled       []string
	awaitingSince map[string]time.Time
	unsaved       bool

	once sync.Once
	wake chan struct{}
}

// openQuestionsFile is the content of the file. A file without pendingAckIds
// has none pending, and one without awaitingVerdicts awaits no verdict.
type openQuestionsFile struct {
	QuestionIDs      *[]string        `json:"questionIds"`
	PendingAckIDs    []string         `json:"pendingAckIds"`
	OpenedAtMs       map[string]int64 `json:"openedAtMs"`
	AwaitingVerdicts map[string]int64 `json:"awaitingVerdicts,omitempty"`
}

func (q *OpenQuestions) signal() chan struct{} {
	q.once.Do(func() { q.wake = make(chan struct{}, 1) })
	return q.wake
}

// Wake receives a value when the set goes from holding nothing to holding a
// question, an acknowledgement or an awaited verdict, so a waiting Poller asks
// at the busy pace at once. A nil *OpenQuestions never wakes.
func (q *OpenQuestions) Wake() <-chan struct{} {
	if q == nil {
		return nil
	}
	return q.signal()
}

// Load replaces what is held with what was last saved. A missing or damaged
// file, or one with an id that is not a UUID, means nothing is held. A verdict
// key that is not <artifact UUID>.v<version> is skipped alone, so questions and
// acknowledgements in the same file are kept.
func (q *OpenQuestions) Load() {
	if q == nil {
		return
	}
	q.mu.Lock()
	defer q.mu.Unlock()

	wasEmpty := q.emptyLocked()
	q.ids, q.pending, q.opened, q.awaitingSince, q.unsaved = nil, nil, nil, nil, false

	raw, err := os.ReadFile(q.Path)
	if err != nil {
		return
	}
	var saved openQuestionsFile
	if err := json.Unmarshal(raw, &saved); err != nil || saved.QuestionIDs == nil {
		return
	}
	allIDs := slices.Concat(*saved.QuestionIDs, saved.PendingAckIDs)
	if slices.ContainsFunc(allIDs, func(id string) bool { return !dash.IsUUID(id) }) {
		return
	}
	q.ids = slices.Compact(slices.Clone(*saved.QuestionIDs))
	q.pending = slices.Compact(slices.Clone(saved.PendingAckIDs))
	loadedAt := q.now()
	q.opened = make(map[string]time.Time, len(q.ids))
	for _, id := range q.ids {
		ms, ok := saved.OpenedAtMs[id]
		if !ok {
			q.opened[id] = loadedAt
			q.unsaved = true
			continue
		}
		q.opened[id] = time.UnixMilli(ms)
	}
	for key, ms := range saved.AwaitingVerdicts {
		if !validVerdictKey(key) {
			continue
		}
		if q.awaitingSince == nil {
			q.awaitingSince = map[string]time.Time{}
		}
		q.awaitingSince[key] = time.UnixMilli(ms)
	}
	q.wakeLocked(wasEmpty)
}

// Open notes that Dash took the question. It ignores a question whose
// acknowledgement is pending or that was settled in this process, as a late
// delivery of it must not undo that.
func (q *OpenQuestions) Open(questionID string) {
	if q == nil {
		return
	}
	q.mu.Lock()
	defer q.mu.Unlock()

	if slices.Contains(q.pending, questionID) || slices.Contains(q.settled, questionID) {
		return
	}
	wasEmpty := q.emptyLocked()
	if !slices.Contains(q.ids, questionID) {
		q.ids = append(q.ids, questionID)
		q.markOpenedLocked(questionID)
		q.unsaved = true
	}
	q.wakeLocked(wasEmpty)
}

// Expire drops the questions open longer than the await timeout plus its
// margin, and answers with their ids, oldest first. It also drops, without
// reporting them, the artifact versions awaited longer than verdictLifetime. A
// nil *OpenQuestions expires nothing.
func (q *OpenQuestions) Expire() []string {
	if q == nil {
		return nil
	}
	q.mu.Lock()
	defer q.mu.Unlock()

	q.expireVerdictsLocked()

	expiredBefore := q.now().Add(-openQuestionLifetime)
	var expired []string
	for _, id := range q.ids {
		if q.opened[id].Before(expiredBefore) {
			expired = append(expired, id)
		}
	}
	if len(expired) == 0 {
		return nil
	}
	q.ids = slices.DeleteFunc(q.ids, func(id string) bool { return slices.Contains(expired, id) })
	for _, id := range expired {
		delete(q.opened, id)
	}
	q.unsaved = true
	return expired
}

// Settle closes the question with no acknowledgement owed, because the agent
// answered it itself.
func (q *OpenQuestions) Settle(questionID string) {
	if q == nil {
		return
	}
	q.mu.Lock()
	defer q.mu.Unlock()
	q.settleLocked(questionID)
}

// MoveToPendingAck closes the question, open or not, and owes Dash an
// acknowledgement, because its answer is dealt with locally.
func (q *OpenQuestions) MoveToPendingAck(questionID string) {
	if q == nil {
		return
	}
	q.mu.Lock()
	defer q.mu.Unlock()

	wasEmpty := q.emptyLocked()
	q.settleLocked(questionID)
	if !slices.Contains(q.pending, questionID) {
		q.pending = append(q.pending, questionID)
		q.unsaved = true
	}
	q.wakeLocked(wasEmpty)
}

// DropPendingAck forgets acknowledgements Dash has confirmed.
func (q *OpenQuestions) DropPendingAck(questionIDs []string) {
	if q == nil {
		return
	}
	q.mu.Lock()
	defer q.mu.Unlock()

	before := len(q.pending)
	q.pending = slices.DeleteFunc(q.pending, func(id string) bool { return slices.Contains(questionIDs, id) })
	if len(q.pending) != before {
		q.unsaved = true
	}
}

// PendingAck is the questions whose acknowledgement is still to be sent or
// confirmed, oldest first.
func (q *OpenQuestions) PendingAck() []string {
	if q == nil {
		return nil
	}
	q.mu.Lock()
	defer q.mu.Unlock()
	return slices.Clone(q.pending)
}

// Any is true while a question is open, an acknowledgement is pending or an
// artifact is awaiting its verdict.
func (q *OpenQuestions) Any() bool {
	if q == nil {
		return false
	}
	q.mu.Lock()
	defer q.mu.Unlock()
	return !q.emptyLocked()
}

// Save writes the set if it changed since it was loaded or last saved,
// replacing the file atomically.
func (q *OpenQuestions) Save() error {
	if q == nil {
		return nil
	}
	q.mu.Lock()
	defer q.mu.Unlock()
	if !q.unsaved {
		return nil
	}

	openedAt := make(map[string]int64, len(q.ids))
	for _, id := range q.ids {
		openedAt[id] = q.opened[id].UnixMilli()
	}
	awaitingVerdicts := make(map[string]int64, len(q.awaitingSince))
	for key, since := range q.awaitingSince {
		awaitingVerdicts[key] = since.UnixMilli()
	}
	questionIDs := nonNil(q.ids)
	content, err := json.Marshal(openQuestionsFile{
		QuestionIDs:      &questionIDs,
		PendingAckIDs:    nonNil(q.pending),
		OpenedAtMs:       openedAt,
		AwaitingVerdicts: awaitingVerdicts,
	})
	if err != nil {
		return fmt.Errorf("encode the open questions: %w", err)
	}
	if err := atomicfile.Write(q.Path, content, openQuestionsMode); err != nil {
		return err
	}
	q.unsaved = false
	return nil
}

func (q *OpenQuestions) rememberSettledLocked(id string) {
	if slices.Contains(q.settled, id) {
		return
	}
	q.settled = append(q.settled, id)
	if len(q.settled) > settledMemory {
		q.settled = slices.Clone(q.settled[len(q.settled)-settledMemory:])
	}
}

func (q *OpenQuestions) settleLocked(questionID string) {
	q.rememberSettledLocked(questionID)
	before := len(q.ids)
	q.ids = slices.DeleteFunc(q.ids, func(id string) bool { return id == questionID })
	if len(q.ids) != before {
		delete(q.opened, questionID)
		q.unsaved = true
	}
}

func (q *OpenQuestions) markOpenedLocked(questionID string) {
	if q.opened == nil {
		q.opened = map[string]time.Time{}
	}
	q.opened[questionID] = q.now()
}

func (q *OpenQuestions) now() time.Time {
	if q.Now == nil {
		return time.Now()
	}
	return q.Now()
}

func (q *OpenQuestions) emptyLocked() bool {
	return len(q.ids) == 0 && len(q.pending) == 0 && len(q.awaitingSince) == 0
}

func (q *OpenQuestions) wakeLocked(wasEmpty bool) {
	if !wasEmpty || q.emptyLocked() {
		return
	}
	select {
	case q.signal() <- struct{}{}:
	default:
	}
}

func nonNil(ids []string) []string {
	if ids == nil {
		return []string{}
	}
	return ids
}
