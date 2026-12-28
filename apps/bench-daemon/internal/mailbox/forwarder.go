// Package mailbox carries the agents' mailbox envelopes from the outbox
// folders the dash hooks write on a bench to Mission Control. It follows the
// same rules as the hooks' own relay, so either can send a bench's mailbox
// without an envelope being lost or sent twice.
package mailbox

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"maps"
	"slices"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/backoff"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/files"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/runscope"
)

const (
	defaultPollInterval = time.Second
	defaultRejectedPoll = 10 * time.Minute
	releaseTimeout      = 5 * time.Second
)

// SendFunc sends one batch of envelopes to Dash and answers one result per
// envelope. Any error means the batch was not taken and will be sent again;
// dash.ErrKeyRejected means Dash refuses the key.
type SendFunc func(ctx context.Context, envelopes []json.RawMessage) ([]dash.MailboxResult, error)

// LogFunc writes one line to relay.log.
type LogFunc func(now time.Time, format string, args ...any)

// Forwarder sends the agents' mailbox outboxes to Dash for as long as it runs.
// While it runs it holds the claim the hooks check before starting a relay, so
// the two never send at once, and it lets the claim go when it stops.
//
// An envelope's file is deleted only when Dash has answered for it, or, for an
// artifact whose content can never be sent, when its session's inbox has been
// told so. While Dash is unreachable, or says content is still missing, the
// files stay where they are and the Forwarder retries, waiting twice as long
// after each failure up to MaxBackoff. The content files an artifact named are
// deleted with its envelope's file, once no other envelope in the session
// names them.
type Forwarder struct {
	// Root is the folder holding one folder per session, each with an outbox/.
	Root string

	// Files reads and writes what is under Root. Nil means files.Host.
	Files files.FS

	// Gate says which of a task run's files are taken. Nil takes them all.
	Gate *runscope.Gate

	// Claim says when this Forwarder may send: the single-sender claim shared
	// with heartbeat forwarding and the hooks, or for a task run's own root,
	// whether that claim is held.
	Claim Claim

	Send SendFunc

	// Masker masks the credentials of agent runs in each envelope and the
	// content it names, on disk, before either is sent. Nil masks nothing.
	Masker *Masker

	// HasContent and UploadContent, when both are set, make the Forwarder
	// upload the content each agent.artifact names, from the session's
	// artifacts/ folder, before it sends the envelope. Content Dash is known to
	// hold is not asked for again. Without both, artifacts are sent as they are.
	HasContent    HasContentFunc
	UploadContent UploadContentFunc

	// Out receives a line when sending starts failing and when it recovers. Nil discards them.
	Out io.Writer

	// RelayLog receives the envelopes Dash refused and the files set aside. Nil discards them.
	RelayLog LogFunc

	// Questions, when set, is told which questions and artifacts were
	// delivered, so the Poller asks for their answers and verdicts often, and
	// which questions the agent settled itself.
	// It is read from its file each time Run takes the claim, and saved before
	// the files of the envelopes it was told about are deleted.
	Questions *OpenQuestions

	// SharesQuestions says another Forwarder loads Questions, so this one only
	// adds to it.
	SharesQuestions bool

	// Holding, when set, tells whether Run holds Claim, so the Poller asks
	// Dash only while this process is the sender. Nil signals nothing.
	Holding *Holding

	// Lease, when set, is the reader lease keeper the Forwarder tells when
	// Dash refuses the key and removes as it gives the claim up. Nil means
	// there is none.
	Lease *ReaderLeaseKeeper

	// PollInterval is how often a caught-up Forwarder looks for new files.
	// Zero means one second.
	PollInterval time.Duration

	// MinBackoff and MaxBackoff bound the wait between attempts while Dash is
	// unreachable. Zero means one second and five minutes.
	MinBackoff time.Duration
	MaxBackoff time.Duration

	// RejectedPoll is how long Run waits to ask again after Dash refuses the
	// key. Zero means ten minutes.
	RejectedPoll time.Duration

	confirmed confirmedContent

	// rejected holds the artifacts rejected locally, by session and id, so a
	// question naming one is refused instead of being sent and answered 409.
	rejected map[string]struct{}

	// unlisted holds the outboxes of a task run that could not be listed, so
	// each is logged once.
	unlisted map[string]struct{}

	// unmasked holds the outbox files kept back because they could not be
	// masked, so each is logged once.
	unmasked map[string]struct{}

	// unrecorded holds the notes kept because their refusal could not be
	// written, so each is logged once.
	unrecorded map[string]struct{}
}

// Claim is what a Forwarder must hold to send. relaylock.Lock is one.
type Claim interface {
	Acquire(ctx context.Context) (bool, error)
	Release(ctx context.Context) error
}

// Waiting lists the envelope files still to be sent, and the outboxes of a
// task run that could not be looked into. Once ctx is done no further file is
// read, and it answers ctx's error, since what waits is then not known.
func (f *Forwarder) Waiting(ctx context.Context) ([]string, error) {
	paths, scope, err := f.outboxFiles(nil)
	if scope.Boxed {
		paths = slices.DeleteFunc(paths, func(path string) bool { return ctx.Err() == nil && f.refuses(scope, path) })
	}
	if ctxErr := ctx.Err(); ctxErr != nil {
		return nil, ctxErr
	}
	return append(paths, slices.Sorted(maps.Keys(f.unlisted))...), err
}

// refuses says whether the file is a whole envelope the run may not send. One
// that cannot be read, or is not JSON, is left to the pass that sets it aside.
func (f *Forwarder) refuses(scope runscope.Scope, path string) bool {
	raw, err := f.files().ReadFile(path)
	if err != nil || !json.Valid(raw) {
		return false
	}
	if scope.AdmitsEnvelope(raw) {
		return scope.MisfiledNote(raw)
	}
	f.Gate.Refuse(path)
	return true
}

func (f *Forwarder) files() files.FS { return files.Or(f.Files) }

// Run forwards the outboxes until ctx is done, which is not an error. Like the
// heartbeat forwarder it takes the claim before every pass, and sends nothing
// while another live process holds it. A key Dash refuses slows Run to one ask
// every RejectedPoll, in case the bench is paired again.
func (f *Forwarder) Run(ctx context.Context) error {
	defer f.giveUpClaim(ctx)

	failures := 0
	waiting := false
	rejected := false
	ignored := map[string]struct{}{}
	sending := false
	for {
		holding, err := f.Claim.Acquire(ctx)
		if ctx.Err() != nil {
			f.Holding.Set(false)
			return nil
		}
		if holding && !sending && !f.SharesQuestions {
			f.Questions.Load()
		}
		sending = holding
		f.Holding.Set(holding)
		if !holding {
			f.waitForClaim(&waiting, err)
			if !sleep(ctx, f.pollInterval()) {
				return nil
			}
			continue
		}
		if waiting {
			waiting = false
			f.say("took over sending the mailbox")
		}

		sent, err := f.deliverAll(ctx, ignored)
		if ctx.Err() != nil {
			return nil
		}

		wait := f.pollInterval()
		switch {
		case errors.Is(err, dash.ErrKeyRejected):
			if !rejected {
				f.say("Dash rejected the bench key, keeping the mailbox and asking again later: %v", err)
			}
			rejected = true
			f.Lease.Rejected(leaseSourceForwarder, true)
			failures = 0
			wait = f.rejectedPoll()
		case err != nil:
			if failures == 0 {
				f.say("could not send the mailbox, keeping it and retrying: %v", err)
			}
			failures++
			rejected = false
			wait = backoff.Delay(failures, f.MinBackoff, f.MaxBackoff)
		default:
			if failures > 0 || rejected {
				f.say("the mailbox is reaching Dash again")
			}
			failures = 0
			rejected = false
			if sent {
				f.Lease.Rejected(leaseSourceForwarder, false)
			}
		}

		if !sleep(ctx, wait) {
			return nil
		}
	}
}

// waitForClaim says why Run is not sending, once per wait.
func (f *Forwarder) waitForClaim(waiting *bool, acquireErr error) {
	if *waiting || f.SharesQuestions {
		return
	}
	*waiting = true

	if acquireErr != nil {
		f.say("could not take over sending the mailbox, retrying: %v", acquireErr)
		return
	}
	f.say("another process is sending the mailbox; taking over when it lets go")
}

// giveUpClaim lets go of the claim, and of the reader lease with it. It uses a
// context of its own, so the claim is still given up when ctx is what ended Run.
func (f *Forwarder) giveUpClaim(ctx context.Context) {
	f.Holding.Set(false)
	f.Lease.Remove()
	releasing, cancel := context.WithTimeout(context.WithoutCancel(ctx), releaseTimeout)
	defer cancel()
	if err := f.Claim.Release(releasing); err != nil {
		f.say("could not give up the mailbox claim: %v", err)
	}
}

func (f *Forwarder) pollInterval() time.Duration {
	if f.PollInterval == 0 {
		return defaultPollInterval
	}
	return f.PollInterval
}

func (f *Forwarder) rejectedPoll() time.Duration {
	if f.RejectedPoll == 0 {
		return defaultRejectedPoll
	}
	return f.RejectedPoll
}

func (f *Forwarder) say(format string, args ...any) {
	if f.Out != nil {
		_, _ = fmt.Fprintf(f.Out, format+"\n", args...)
	}
}

func (f *Forwarder) logRelay(format string, args ...any) {
	if f.RelayLog != nil {
		f.RelayLog(time.Now(), format, args...)
	}
}

// sleep waits for d and reports false if ctx ended first.
func sleep(ctx context.Context, d time.Duration) bool {
	timer := time.NewTimer(d)
	defer timer.Stop()

	select {
	case <-ctx.Done():
		return false
	case <-timer.C:
		return true
	}
}
