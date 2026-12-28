package command

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/files"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/heartbeats"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/mailbox"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/missions"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/relaylock"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/runscope"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/runstate"
)

const (
	defaultRunPoll = time.Second

	// undeliveredFor is how long the folders of an ended run are kept while
	// something in them cannot be sent.
	undeliveredFor = 7 * 24 * time.Hour

	// defaultRunLastTry leaves room for several of the senders' longest waits:
	// five minutes while Dash is unreachable, ten once it refuses the key.
	defaultRunLastTry = 30 * time.Minute

	defaultRunLastTryLimit = 24 * time.Hour

	maxReported = 20

	// deleteAgainPolls is how many polls go by before a run's folders that
	// could not be removed, or deleted once removed, are tried again.
	deleteAgainPolls = 60
)

func (d *Daemon) runStates() *runstate.Store {
	if d.RunStates != nil || d.Tasks == nil {
		return d.RunStates
	}
	return d.Tasks.States
}

func (d *Daemon) runPoll() time.Duration { return cmp.Or(d.RunPoll, defaultRunPoll) }

func (d *Daemon) runLastTry() time.Duration { return cmp.Or(d.RunLastTry, defaultRunLastTry) }

func (d *Daemon) runLastTryLimit() time.Duration {
	return cmp.Or(d.RunLastTryLimit, defaultRunLastTryLimit)
}

// runServer sends what task runs leave in their own state folders, one worker
// to a run, so one run's trouble never delays another's. The workers send only
// while the daemon holds the single-sender claim.
type runServer struct {
	daemon *Daemon
	states *runstate.Store
	poll   time.Duration

	holding *mailbox.Holding
	lease   *mailbox.ReaderLeaseKeeper
	out     io.Writer

	// forwarder, heartbeats, reporter and keeper are what a run's own are
	// copied from. reporter and keeper are nil when the daemon has neither.
	forwarder  func() *mailbox.Forwarder
	heartbeats func() *heartbeats.Forwarder
	reporter   func(holding *mailbox.Holding) *missions.Reporter
	keeper     func(holding *mailbox.Holding) *missions.MemoryKeeper

	// removed receives a value after a run's folders were set aside.
	removed chan struct{}
}

// Run serves the runs, those an earlier daemon left too, until ctx ends.
func (r *runServer) Run(ctx context.Context) {
	var working sync.WaitGroup
	defer working.Wait()

	r.removed = make(chan struct{}, 1)
	working.Go(func() { r.deleteRemoved(ctx) })

	workers := map[string]chan struct{}{}
	tick := time.NewTicker(r.poll)
	defer tick.Stop()

	unreadable := false
	for {
		states, err := r.states.States()
		if err != nil && !unreadable {
			r.log("could not read the state folders of task runs: %v", err)
		}
		unreadable = err != nil

		for _, state := range states {
			if done, running := workers[state.TaskID]; running && !closed(done) {
				continue
			}
			if ctx.Err() != nil {
				return
			}
			done := make(chan struct{})
			workers[state.TaskID] = done
			working.Go(func() {
				defer close(done)
				r.serve(ctx, state)
			})
		}

		select {
		case <-ctx.Done():
			return
		case <-r.states.Changed():
		case <-tick.C:
		}
	}
}

// deleteRemoved deletes the folders of removed runs, those an earlier daemon
// left too, until ctx ends. No worker waits for it.
func (r *runServer) deleteRemoved(ctx context.Context) {
	failed := false
	for {
		err := r.states.DeleteRemoved(ctx)
		if ctx.Err() != nil {
			return
		}
		if err != nil && !failed {
			r.log("could not delete all that removed task runs left in %s, will keep trying: %v", r.states.Dir, err)
		}
		failed = err != nil

		var retry <-chan time.Time
		if failed {
			retry = time.After(deleteAgainPolls * r.poll)
		}
		select {
		case <-ctx.Done():
			return
		case <-r.removed:
		case <-retry:
		}
	}
}

func closed(done <-chan struct{}) bool {
	select {
	case <-done:
		return true
	default:
		return false
	}
}

// serve forwards one run's folders until ctx ends, or until the run has ended,
// nothing is left waiting and the folders are removed. While removing them
// fails nothing is sent, unless more has come in. They are opened again after
// each failure, since what was open may be set aside for deletion.
func (r *runServer) serve(ctx context.Context, state runstate.State) {
	tick := time.NewTicker(r.poll)
	defer tick.Stop()

	var last ending
	confined := r.open(ctx, state, tick.C, &last)
	if confined == nil {
		return
	}
	defer func() { _ = confined.Close() }()

	content := &heldContent{}
	gate := r.gate(state.TaskID)
	stop, sending := r.forward(ctx, state, confined, content, gate), true
	defer func() { stop() }()

	for {
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		}

		current, held, err := r.states.State(state.TaskID)
		if err != nil {
			continue
		}
		if !held {
			return
		}
		last.follow(current)
		var left []string
		if current.Ended() {
			left = waiting(ctx, current, confined, gate)
		}
		if ctx.Err() != nil {
			return
		}
		if !current.Ended() || r.keeps(current, confined, left, gate, content, &last) {
			if !sending {
				stop, sending = r.forward(ctx, current, confined, content, gate), true
			}
			continue
		}

		if sending {
			stop()
			sending = false
			left = waiting(ctx, current, confined, gate)
			if ctx.Err() != nil {
				return
			}
			if r.keeps(current, confined, left, gate, content, &last) {
				continue
			}
			if len(left) > 0 && !last.lost {
				r.report(current, left)
				last.lost = true
			}
		}
		if time.Now().Before(last.removeAgain) {
			continue
		}
		if r.remove(current.TaskID, &last) {
			return
		}
		reopened := r.open(ctx, current, tick.C, &last)
		if reopened == nil {
			return
		}
		_ = confined.Close()
		confined = reopened
	}
}

// keeps reports whether an ended run's folders stay so that its senders can
// send what is left. undeliveredFor after the run ended they stay only while
// another process holds the claim, or until the last try is over.
func (r *runServer) keeps(state runstate.State, confined *files.Confined, left []string, gate *runscope.Gate, content *heldContent, last *ending) bool {
	if len(left) == 0 {
		last.try.pause()
		return false
	}
	if last.lost {
		return false
	}
	expired := time.Since(state.EndedAt) > undeliveredFor
	if !expired || !r.holding.Held() {
		last.try.pause()
		if !last.kept {
			r.log("keeping the state folders of task %s until what it left waiting is sent", state.TaskID)
			last.kept = true
		}
		return true
	}

	if !last.trying {
		r.log("task %s: ended over %s ago, trying one last time to send what it left", state.TaskID, undeliveredFor)
		last.trying = true
	}
	hooks := heartbeats.Dir{Root: state.HooksRoot(), Files: confined, Gate: gate}
	return !last.try.over(int64(len(left))+hooks.Unsent(), content.count(), r.daemon.runLastTry(), r.daemon.runLastTryLimit())
}

// lastTry times the last try to send what an expired run left. Only time in
// which its senders could send counts.
type lastTry struct {
	// since is when less was last left than the look before, which found left,
	// or Dash last held more of the content, which was held. It is not the least
	// there ever was, since a look that could not read a folder finds too little.
	since time.Time
	left  int64
	held  int

	// tried is how long the try has gone on in all, up to seen.
	tried time.Duration
	seen  time.Time
}

// over takes how much is left and how much content Dash holds, and reports
// whether window has passed without either getting better, or the try has gone
// on for limit whatever it got through.
func (t *lastTry) over(left int64, held int, window, limit time.Duration) bool {
	now := time.Now()
	if !t.seen.IsZero() {
		t.tried += now.Sub(t.seen)
	}
	t.seen = now
	if t.since.IsZero() || left < t.left {
		t.since = now
	}
	t.left = left
	if held > t.held {
		t.since, t.held = now, held
	}
	return now.Sub(t.since) >= window || t.tried >= limit
}

// pause stops the clock until over is called again, which gives the try a
// whole window again but not a new limit.
func (t *lastTry) pause() { t.since, t.seen = time.Time{}, time.Time{} }

// heldContent is the artifact content of one run that Dash is known to hold. A
// batch is sent only once all its content is there, so until then this alone
// shows that its senders get further.
type heldContent struct {
	mu     sync.Mutex
	hashes map[string]struct{}
}

// watch has the forwarder's own questions and uploads noted.
func (c *heldContent) watch(forwarder *mailbox.Forwarder) {
	has, upload := forwarder.HasContent, forwarder.UploadContent
	if has == nil || upload == nil {
		return
	}
	forwarder.HasContent = func(ctx context.Context, sha256 string) (bool, error) {
		held, err := has(ctx, sha256)
		if held && err == nil {
			c.note(sha256)
		}
		return held, err
	}
	forwarder.UploadContent = func(ctx context.Context, sha256, mediaType string, content []byte) error {
		err := upload(ctx, sha256, mediaType, content)
		if err == nil {
			c.note(sha256)
		}
		return err
	}
}

func (c *heldContent) note(sha256 string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.hashes == nil {
		c.hashes = map[string]struct{}{}
	}
	c.hashes[sha256] = struct{}{}
}

func (c *heldContent) count() int {
	c.mu.Lock()
	defer c.mu.Unlock()
	return len(c.hashes)
}

// ending is what one worker has done about one ending of its run. The flags
// are what it has said, so that it says each only once.
type ending struct {
	at                         time.Time
	kept, trying, lost, failed bool
	try                        lastTry

	// unopened says that lost is set only because the folders could not be
	// opened.
	unopened bool

	// removeAgain is when to try again to remove the folders.
	removeAgain time.Time
}

// follow starts afresh when the run has gone on, or ended again, since.
func (e *ending) follow(state runstate.State) {
	if !e.at.Equal(state.EndedAt) {
		*e = ending{at: state.EndedAt}
	}
}

// open answers the run's folder, trying again for as long as it cannot be
// opened. It answers nil once there is nothing left to serve: ctx ended, or the
// run's folders are gone, those of a run that ended long enough ago removed.
// Once they can be opened after all, what is in them no longer counts as lost.
func (r *runServer) open(ctx context.Context, state runstate.State, tick <-chan time.Time, last *ending) *files.Confined {
	unopened := false
	for {
		confined, err := files.OpenConfined(state.Dir)
		if err == nil {
			if last.unopened {
				last.lost, last.unopened = false, false
			}
			return confined
		}
		gone := errors.Is(err, fs.ErrNotExist)
		if !gone && !unopened {
			r.log("task %s: could not open its state folders, so nothing in them is sent: %v", state.TaskID, err)
			unopened = true
		}

		current, held, stateErr := r.states.State(state.TaskID)
		if stateErr == nil && (!held || (gone && !current.Ended())) {
			return nil
		}
		if stateErr == nil {
			last.follow(current)
		}
		expired := current.Ended() && time.Since(current.EndedAt) > undeliveredFor
		if stateErr == nil && (gone && current.Ended() || expired) {
			if !gone && !last.lost {
				r.log("task %s: removing its state folders %s after it ended, though they could not be opened, so anything unsent in them is lost",
					current.TaskID, undeliveredFor)
				last.lost, last.unopened = true, true
			}
			if !time.Now().Before(last.removeAgain) && r.remove(current.TaskID, last) {
				return nil
			}
		}

		select {
		case <-ctx.Done():
			return nil
		case <-tick:
		}
	}
}

// remove has the folders of an ended run deleted, and says why it could not the
// first time it cannot.
func (r *runServer) remove(taskID string, last *ending) bool {
	err := r.states.Remove(taskID)
	if err != nil && !last.failed && !errors.Is(err, runstate.ErrRunGoesOn) {
		r.log("%v", err)
		last.failed = true
	}
	if err != nil {
		last.removeAgain = time.Now().Add(deleteAgainPolls * r.poll)
		return false
	}

	select {
	case r.removed <- struct{}{}:
	default:
	}
	return true
}

// forward starts the run's senders, which note in content what Dash holds. stop
// ends them and waits for them, and does nothing when called again.
func (r *runServer) forward(ctx context.Context, state runstate.State, confined *files.Confined, content *heldContent, gate *runscope.Gate) (stop func()) {
	running, cancel := context.WithCancel(ctx)
	var working sync.WaitGroup

	holding := &mailbox.Holding{}
	hooks := heartbeats.Dir{Root: state.HooksRoot(), Files: confined, Gate: gate}
	r.copyAwayCache(hooks)

	lease := &mailbox.ReaderLeaseKeeper{
		Root: state.MailboxRoot(), Files: confined, Holding: holding, Bench: r.lease, Renew: r.poll, Out: r.out,
	}
	forwarder := r.forwarder()
	forwarder.Root, forwarder.Files, forwarder.Gate = state.MailboxRoot(), confined, gate
	forwarder.Claim, forwarder.Holding, forwarder.Lease = heldClaim{r.holding}, holding, lease
	forwarder.SharesQuestions, forwarder.PollInterval = true, r.poll
	content.watch(forwarder)
	beats := r.heartbeats()
	beats.Dir, beats.Claim, beats.PollInterval = hooks, heldClaim{r.holding}, r.poll

	working.Go(func() { _ = forwarder.Run(running) })
	working.Go(func() { _ = beats.Run(running) })
	working.Go(func() { lease.Run(running) })
	if reporter := r.reporter(holding); reporter != nil {
		reporter.Records, reporter.Files = hooks.Missions(), confined
		reporter.Assigned = r.assignment(state.TaskID)
		working.Go(func() { reporter.Run(running) })
	}
	if keeper := r.keeper(holding); keeper != nil {
		keeper.Records, keeper.Dir, keeper.Files = hooks.Missions(), hooks.MissionMemory(), confined
		keeper.Assigned = r.assignment(state.TaskID)
		working.Go(func() { keeper.Run(running) })
	}

	return func() {
		cancel()
		working.Wait()
	}
}

// copyAwayCache gives a run the owner's "I'm away" flag as last read, ahead of
// the next presence poll.
func (r *runServer) copyAwayCache(hooks heartbeats.Dir) {
	content, err := files.Host{}.ReadFile(r.daemon.HooksState.AwayCache())
	if err != nil {
		return
	}
	if err := hooks.Files.Write(hooks.AwayCache(), content, 0o600); err != nil {
		r.log("could not tell a task run whether the owner is away: %v", err)
	}
}

// waiting is what in the run's folders has yet to be sent: mailbox envelopes,
// heartbeat lines and the metrics a tee still holds or collects. What cannot
// be looked into counts as waiting; what the gate refuses, and a link, does not.
// A boxed run's tee is not looked for: the daemon gives such a run nothing that
// leads to one, and a process id written in a container means nothing here.
// Once ctx is done the answer is not whole, and nothing may be decided by it.
func waiting(ctx context.Context, state runstate.State, confined *files.Confined, gate *runscope.Gate) []string {
	hooks := heartbeats.Dir{Root: state.HooksRoot(), Files: confined, Gate: gate}

	left, err := (&mailbox.Forwarder{Root: state.MailboxRoot(), Files: confined, Gate: gate}).Waiting(ctx)
	if err != nil {
		left = append(left, err.Error())
	}
	if ctx.Err() != nil {
		return left
	}
	beats, err := hooks.Waiting()
	if err != nil {
		left = append(left, err.Error())
	}
	left = append(left, beats...)
	if state.Boxed {
		return left
	}

	buffer := filepath.Join(hooks.Root, "tee")
	exports, err := confined.ReadDir(buffer)
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		left = append(left, err.Error())
	}
	for _, export := range exports {
		if strings.HasSuffix(export.Name(), ".export") {
			left = append(left, filepath.Join(buffer, export.Name()))
		}
	}
	if (relaylock.Lock{PIDPath: filepath.Join(hooks.Root, "tee.pid"), Files: confined}).Held() {
		left = append(left, "a metrics tee that is still running")
	}
	return left
}

// report says what is deleted unsent with an ended run's folders.
func (r *runServer) report(state runstate.State, left []string) {
	if len(left) == 0 {
		return
	}
	more := ""
	if len(left) > maxReported {
		more = fmt.Sprintf(" and %d more", len(left)-maxReported)
		left = left[:maxReported]
	}
	r.log("task %s: removing its state folders %s after it ended, though these were never sent: %q%s",
		state.TaskID, undeliveredFor, left, more)
}

func (r *runServer) log(format string, args ...any) {
	_, _ = fmt.Fprintf(r.out, format+"\n", args...)
	r.daemon.HooksState.WriteRelayLog(time.Now(), format, args...)
}

// heldClaim lets a run's sender send while the daemon holds the single-sender
// claim. No relay runs for a run's folders, so it takes no claim of its own.
type heldClaim struct{ holding *mailbox.Holding }

// Acquire reports whether the daemon holds the claim.
func (c heldClaim) Acquire(context.Context) (bool, error) { return c.holding.Held(), nil }

// Release does nothing: the claim is the daemon's to give up.
func (c heldClaim) Release(context.Context) error { return nil }
