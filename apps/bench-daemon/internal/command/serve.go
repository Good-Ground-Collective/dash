package command

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"sync"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/activity"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/heartbeats"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/mailbox"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/missions"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/relaylock"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sampling"
)

// Serve loads the pairing, checks that Dash accepts the bench's key by
// fetching the bench's config, and then keeps running until ctx is cancelled,
// so a service manager that restarts an exited daemon does not restart it in a
// loop. When Dash cannot be reached at start, Serve starts from the last config
// it kept, or without one waits and retries with the backoff the forwarder
// uses; a key Dash rejects ends it. While it runs it forwards the agents'
// heartbeats from the hooks' outbox to Dash, so the hooks' own relay stands
// down, and reports the bench's description, metrics, watched processes and
// harnesses. The two run apart: neither waits on the other's trouble with Dash.
//
// A bench saved at the old Mission Control address, https://api.dash.doublel.studio,
// is moved to the new one when the new one answers: Serve saves it before the
// first fetch. A daemon already running that sees requests to the old address
// fail asks again, saves the new address and returns ErrMovedAddress.
func (d *Daemon) Serve(ctx context.Context) error {
	running, stop := context.WithCancelCause(ctx)
	defer stop(nil)

	err := d.serve(running, stop)
	if errors.Is(context.Cause(running), ErrMovedAddress) {
		return ErrMovedAddress
	}
	return err
}

func (d *Daemon) serve(ctx context.Context, stopMoved context.CancelCauseFunc) error {
	bench, ready, err := d.awaitPairedBench(ctx)
	if err != nil {
		return err
	}
	if !ready {
		return nil
	}

	out := shared(d.Out)
	supervisor := d.taskSupervisor(bench, out)
	if supervisor != nil {
		supervisor.SweepLeftovers(ctx)
	}
	bench = d.followMovedAddress(ctx, bench, out)
	bench = d.watchForMove(ctx, bench, out, stopMoved)

	answer, reached, err := d.startingConfig(ctx, bench)
	if err != nil {
		return err
	}
	if ctx.Err() != nil {
		return nil
	}
	config := answer.Config.Payload

	d.say(
		"%s %s as bench %q: watching %d processes, sampling every %d seconds, forwarding heartbeats from %s.",
		startedWith(reached), bench.settings.APIURL, bench.settings.BenchID,
		len(config.WatchList), config.SamplingIntervalSeconds,
		d.HooksState.Root,
	)

	tracker := &activity.Tracker{}
	d.seedActivity(tracker, out)
	d.seedRunActivity(tracker, out)
	var workers []worker
	if d.FolderTests != nil {
		workers = append(workers, loggedFolderTests{tests: d.FolderTests, out: out})
	}
	if updater := d.harnessUpdater(bench, tracker, out); updater != nil {
		workers = append(workers, updater)
	}
	if supervisor != nil {
		if link, err := d.taskLink(bench); err != nil {
			_, _ = fmt.Fprintf(out, "tasks still use the address Mission Control was at when the daemon started: %v\n", err)
		} else {
			supervisor.Link = link
		}
		workers = append(workers, supervisor)
	}
	return runBeside(ctx, workers, func(running context.Context) error {
		if !d.reportsBench() {
			return d.serveHeartbeats(running, bench, answer, out, tracker)
		}

		sampler, err := d.newSampler(bench, answer, supervisedHost{host: d.Host, supervisor: supervisor, off: d.TasksOff}, out)
		if err != nil {
			return err
		}
		return d.serveAll(running, bench, sampler, out, tracker)
	})
}

// seedActivity tells the tracker what the agents were doing before the daemon
// started, from the whole outbox and not only the part the forwarder has yet to
// send, so a session whose heartbeats an earlier run already delivered still
// counts as working. It runs before the harness updater starts, and it reads
// without moving any cursor or sending anything.
func (d *Daemon) seedActivity(tracker *activity.Tracker, out io.Writer) {
	if d.HooksState.Root == "" {
		return
	}
	history, err := d.HooksState.History()
	if err != nil {
		_, _ = fmt.Fprintf(out, "could not read all of the outbox to see what the agents are doing: %v\n", err)
	}
	tracker.Observe(history)
}

// FolderTests tests the bench's folders until Run's context ends, and says on
// Tested when the bench's readiness may have changed. Run logs to out why a test
// failed.
type FolderTests interface {
	Run(ctx context.Context, out io.Writer)
	Tested() <-chan struct{}
}

// loggedFolderTests is FolderTests as a worker that logs where `run` does.
type loggedFolderTests struct {
	tests FolderTests
	out   io.Writer
}

func (l loggedFolderTests) Run(ctx context.Context) { l.tests.Run(ctx, l.out) }

// worker is something `run` keeps going beside the rest until serve returns.
type worker interface {
	Run(ctx context.Context)
}

// runBeside runs the workers, the harness updater and the task supervisor,
// until serve returns. They are stopped first and waited for, so an update or
// a task that is running is not left behind when the daemon stops.
func runBeside(ctx context.Context, workers []worker, serve func(context.Context) error) error {
	if len(workers) == 0 {
		return serve(ctx)
	}

	running, stop := context.WithCancel(ctx)
	defer stop()

	var working sync.WaitGroup
	for _, w := range workers {
		working.Go(func() { w.Run(running) })
	}

	err := serve(running)
	stop()
	working.Wait()
	return err
}

// serveHeartbeats forwards heartbeats beside a poll of the bench's config, which
// replaces the kept config a start without Dash was made from.
func (d *Daemon) serveHeartbeats(ctx context.Context, bench pairedBench, answer dash.ConfigAnswer, out io.Writer, tracker *activity.Tracker) error {
	client, err := dash.New(bench.settings.APIURL, d.benchHTTPClient(bench))
	if err != nil {
		return err
	}
	poller := &sampling.ConfigPoller{
		Dash:    benchLink{daemon: d, client: client, benchID: bench.settings.BenchID},
		ETag:    answer.ETag,
		Poll:    d.Timing.ConfigPoll,
		Changed: func(changed dash.ConfigAnswer) { d.cacheConfig(out, bench, changed) },
		Out:     out,
	}

	running, stop := context.WithCancel(ctx)
	defer stop()

	var polled sync.WaitGroup
	polled.Go(func() { poller.Run(running) })

	err = d.forwardOutboxes(running, bench, out, tracker)
	stop()
	polled.Wait()
	return err
}

// serveAll runs the sampler beside the outbox forwarders. If either stops
// early the other is stopped too, and serveAll returns once both have.
func (d *Daemon) serveAll(ctx context.Context, bench pairedBench, sampler *sampling.Sampler, out io.Writer, tracker *activity.Tracker) error {
	running, stop := context.WithCancel(ctx)
	defer stop()

	var sampled sync.WaitGroup
	sampled.Go(func() {
		_ = sampler.Run(running)
		stop()
	})

	err := d.forwardOutboxes(running, bench, out, tracker)
	stop()
	sampled.Wait()
	return err
}

// forwardOutboxes forwards the mailbox beside the heartbeats until ctx is
// cancelled, and returns once both have stopped. The mailbox forwarder's
// trouble with Dash never stops the heartbeats, and it is only reported.
func (d *Daemon) forwardOutboxes(ctx context.Context, bench pairedBench, out io.Writer, tracker *activity.Tracker) error {
	running, stop := context.WithCancel(ctx)
	defer stop()

	var mailed sync.WaitGroup
	mailed.Go(func() {
		if err := d.forwardMailbox(running, bench, out, tracker); err != nil {
			_, _ = fmt.Fprintf(out, "not forwarding the mailbox: %v\n", err)
		}
	})

	err := d.forwardHeartbeats(running, bench, out, tracker)
	stop()
	mailed.Wait()
	return err
}

// forwardMailbox sends the agents' mailbox outboxes to Dash under the bench's
// key until ctx is cancelled, holding the same single-sender claim as heartbeat
// forwarding, and beside it brings the answers back into the session inboxes
// and caches the owner's "I'm away" flag. Artifact content is uploaded before
// the envelopes that name it, and the verdicts and comments on the artifacts
// come back into the inboxes with the answers. The key is read from the
// keychain for every request. A Daemon with no HooksState or MailboxRoot has nothing to
// forward. The answers and presence are asked for only while this process holds
// that claim, as the hooks' relay does, so a bench is served by one sender; the
// answers' trouble with Dash never stops the forwarding. Mission status is
// reported and mission memory is kept under the same claim, and so is the
// reader lease that tells writers the mailbox is read.
func (d *Daemon) forwardMailbox(ctx context.Context, bench pairedBench, out io.Writer, tracker *activity.Tracker) error {
	if d.HooksState.Root == "" || d.MailboxRoot == "" {
		return nil
	}

	client, err := dash.New(bench.settings.APIURL, d.benchHTTPClient(bench))
	if err != nil {
		return fmt.Errorf("config file: %w", err)
	}
	reporter := d.reporterName(bench.settings.BenchID)
	hasContent, uploadContent, err := d.artifactContent(bench, reporter)
	if err != nil {
		return err
	}
	questions := &mailbox.OpenQuestions{Path: d.HooksState.OpenQuestions()}
	holding := &mailbox.Holding{}

	timing := d.MailboxTiming
	if timing.MinBackoff == 0 {
		timing.MinBackoff = d.Timing.MinBackoff
	}
	if timing.MaxBackoff == 0 {
		timing.MaxBackoff = d.Timing.MaxBackoff
	}
	link := benchLink{daemon: d, client: client, benchID: bench.settings.BenchID}
	lease := &mailbox.ReaderLeaseKeeper{Root: d.MailboxRoot, Holding: holding, Out: out}
	var runs mailbox.RunMailboxes
	states := d.runStates()
	if states != nil {
		runs = runMailboxes{states: states}
	}
	poller := &mailbox.Poller{
		Runs:      runs,
		Lease:     lease,
		Link:      link,
		Root:      d.MailboxRoot,
		AwayCache: d.HooksState.AwayCache(),
		Questions: questions,
		Holding:   holding,
		Out:       out,
		RelayLog:  d.HooksState.WriteRelayLog,
		Timing:    timing,
	}

	running, stop := context.WithCancel(ctx)
	defer stop()

	var polled sync.WaitGroup
	polled.Go(func() { poller.Run(running) })

	polled.Go(func() { lease.Run(running) })

	if missionReporter := d.missionReporter(client, reporter, tracker, holding, out); missionReporter != nil {
		polled.Go(func() { missionReporter.Run(running) })
	}

	if keeper := d.missionMemoryKeeper(link, tracker, holding, out); keeper != nil {
		polled.Go(func() { keeper.Run(running) })
	}

	newForwarder := func() *mailbox.Forwarder {
		return &mailbox.Forwarder{
			HasContent:    hasContent,
			UploadContent: uploadContent,
			Questions:     questions,
			Out:           out,
			RelayLog:      d.HooksState.WriteRelayLog,
			Masker:        d.masker(),
			Send:          d.sendMailbox(client, reporter),
			MinBackoff:    d.Timing.MinBackoff,
			MaxBackoff:    d.Timing.MaxBackoff,
		}
	}
	if states != nil {
		server := &runServer{
			daemon: d, states: states, poll: d.runPoll(), holding: holding, lease: lease, out: out,
			forwarder: newForwarder,
			heartbeats: func() *heartbeats.Forwarder {
				return &heartbeats.Forwarder{
					Out: out, Send: d.sendHeartbeats(client, reporter, tracker), RelayLog: d.HooksState.WriteRelayLog,
					MinBackoff: d.Timing.MinBackoff, MaxBackoff: d.Timing.MaxBackoff,
				}
			},
			reporter: func(holding *mailbox.Holding) *missions.Reporter {
				return d.missionReporter(client, reporter, tracker, holding, out)
			},
			keeper: func(holding *mailbox.Holding) *missions.MemoryKeeper {
				return d.missionMemoryKeeper(link, tracker, holding, out)
			},
		}
		polled.Go(func() { server.Run(running) })
	}

	forwarder := newForwarder()
	forwarder.Root = d.MailboxRoot
	forwarder.Claim = relaylock.Lock{PIDPath: d.HooksState.RelayPID()}
	forwarder.Holding, forwarder.Lease = holding, lease
	err = forwarder.Run(running)
	stop()
	polled.Wait()
	return err
}

func (d *Daemon) sendMailbox(client *dash.Client, reporter string) mailbox.SendFunc {
	return func(ctx context.Context, batch []json.RawMessage) ([]dash.MailboxResult, error) {
		current, err := d.loadPairedBench(ctx)
		if err != nil {
			return nil, err
		}
		return client.SendMailbox(ctx, reporter, current.key, batch)
	}
}

// sendHeartbeats masks a batch of heartbeats, notes what the agents are doing
// and sends it under the bench's key.
func (d *Daemon) sendHeartbeats(client *dash.Client, reporter string, tracker *activity.Tracker) heartbeats.SendFunc {
	return func(ctx context.Context, batch []json.RawMessage) ([]dash.HeartbeatResult, error) {
		batch, err := d.masker().Envelopes(batch)
		if err != nil {
			return nil, err
		}
		tracker.Observe(batch)
		current, err := d.loadPairedBench(ctx)
		if err != nil {
			return nil, err
		}
		return client.SendHeartbeats(ctx, reporter, current.key, batch)
	}
}

// forwardHeartbeats sends the hooks' outbox to Dash under the bench's key until
// ctx is cancelled. The key is read from the keychain for every batch, so a
// bench paired again while the daemon runs is picked up. A Daemon with no
// HooksState has nothing to forward and waits for ctx.
func (d *Daemon) forwardHeartbeats(ctx context.Context, bench pairedBench, out io.Writer, tracker *activity.Tracker) error {
	if d.HooksState.Root == "" {
		<-ctx.Done()
		return nil
	}

	client, err := dash.New(bench.settings.APIURL, d.benchHTTPClient(bench))
	if err != nil {
		return fmt.Errorf("config file: %w", err)
	}
	reporter := d.reporterName(bench.settings.BenchID)

	forwarder := &heartbeats.Forwarder{
		Dir:  d.HooksState,
		Out:  out,
		Send: d.sendHeartbeats(client, reporter, tracker),
	}
	return forwarder.Run(ctx)
}

// masker keeps the credentials of agent runs out of what the bench forwards. It
// is nil for a daemon that runs no tasks.
func (d *Daemon) masker() *mailbox.Masker {
	if d.Tasks == nil {
		return nil
	}
	return d.Tasks.Masker
}

func startedWith(reached bool) string {
	if reached {
		return "Connected to"
	}
	return "Starting from the last config for"
}
