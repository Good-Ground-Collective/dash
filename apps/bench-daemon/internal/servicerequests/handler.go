// Package servicerequests answers the services a task's agent asks for while it
// runs, through the services folders of the run's mailbox. Everything in those
// folders is written by untrusted code, while the handler runs as the bench's
// account and can reach its container engine.
package servicerequests

import (
	"context"
	"errors"
	"slices"
	"sync"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/files"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/runscope"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const (
	defaultInterval = time.Second
	// lookLimit bounds the look at whether a service already runs.
	lookLimit = 10 * time.Second

	maxAdded           = 5
	maxStarts          = 20
	maxJoined          = 100
	maxRequestsPerLook = 20
	maxSessionsPerLook = 64
)

// Services are the services of one run's stack. sandbox.Stack is one.
type Services interface {
	// ServiceRunning says whether the service was started and still runs.
	ServiceRunning(ctx context.Context, name string) (bool, error)
	// AddService starts the service and returns once it is healthy. One that
	// runs is sandbox.ErrAlreadyRunning.
	AddService(ctx context.Context, service standards.StackService) error
}

// Options are what the handler of one run is given.
type Options struct {
	// Mailbox is the run's mailbox root, opened, and Root is its path. The
	// handler closes Mailbox.
	Mailbox *files.Confined
	Root    string
	// Session is the one session folder looked at. Empty means every folder,
	// which only a mailbox of the run's own allows.
	Session string
	// Scope answers whose folders the run's are as it is now, since sessions are
	// bound while the run works. Only the folders it lets be looked into are
	// served, and none while the run waits for a session or after an error. Nil
	// means every folder is served.
	Scope func() (runscope.Scope, error)
	// Services is nil for a run with no stack, whose requests are all refused.
	Services Services
	// Allowed are the services that can be added, the first of a name counting.
	Allowed []standards.StackService
	// Interval is the time between looks. Zero means one second.
	Interval time.Duration
	// Log writes one line of the bench's log.
	Log func(format string, args ...any)
}

// Handler answers one run's requests in a goroutine of its own, until it is
// stopped. A nil Handler does nothing. All but options, cancel, done and the
// channel and group of the starts belongs to that goroutine.
type Handler struct {
	options Options
	cancel  context.CancelFunc
	done    chan struct{}

	// waiting holds, for each service being started, the requests its outcome
	// answers, and joined counts those past the first of each.
	waiting map[string][]request
	joined  int
	// added are the services this handler started, less those found stopped
	// when the limit on them was reached.
	added  map[string]bool
	starts int
	// lastSession is where the latest look stopped, so that the next goes on
	// from there.
	lastSession string
	// lastForeign is the same for the folders that are not served, which take
	// no turn from those that are.
	lastForeign string
	logged      map[string]bool

	// outcomes holds as many as the starts a run may try, so that no start
	// blocks on a handler that has stopped.
	outcomes chan outcome
	starting sync.WaitGroup
}

type outcome struct {
	service standards.StackService
	err     error
}

// Start discards the requests and replies an earlier run left, which nobody
// waits for, and then answers requests until Stop is called or ctx ends.
func Start(ctx context.Context, options Options) *Handler {
	ctx, cancel := context.WithCancel(ctx)
	h := &Handler{
		options: options,
		cancel:  cancel,
		done:    make(chan struct{}),
		waiting: map[string][]request{},
		added:   map[string]bool{},
		logged:  map[string]bool{},

		outcomes: make(chan outcome, maxStarts),
	}
	h.discardLeftovers()

	go h.serve(ctx)
	return h
}

// Stop ends the pulls and starts in flight, without waiting for them. Nothing
// new is started and no reply is begun afterwards.
func (h *Handler) Stop() {
	if h != nil {
		h.cancel()
	}
}

// Close stops the handler and returns once all of its goroutines have ended.
func (h *Handler) Close() {
	if h == nil {
		return
	}
	h.cancel()
	<-h.done
}

func (h *Handler) serve(ctx context.Context) {
	defer close(h.done)
	defer func() { _ = h.options.Mailbox.Close() }()
	defer h.starting.Wait()

	interval := h.options.Interval
	if interval <= 0 {
		interval = defaultInterval
	}
	ticker := time.NewTicker(interval)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case ended := <-h.outcomes:
			h.finish(ctx, ended)
		case <-ticker.C:
			h.look(ctx)
		}
	}
}

// look takes the requests waiting in the folders of the sessions it serves, up
// to the limit of one look.
func (h *Handler) look(ctx context.Context) {
	served, foreign := h.scopedSessions()
	h.noteForeign(foreign)

	left := maxRequestsPerLook
	for _, session := range inTurn(served, h.lastSession) {
		if left == 0 || ctx.Err() != nil {
			return
		}
		left -= h.lookIn(ctx, session, left)
		h.lastSession = session
	}
}

// answer refuses the request at once, joins it to a start of its service in
// progress, or begins one.
func (h *Handler) answer(ctx context.Context, asked request, name string) {
	index := slices.IndexFunc(h.options.Allowed, func(service standards.StackService) bool { return service.Name == name })
	known := ""
	if index >= 0 {
		known = name
	}

	switch {
	case h.options.Services == nil:
		h.refuse(ctx, asked, notBoxed(known))
		return
	case index < 0:
		h.refuse(ctx, asked, unknownService)
		return
	}

	service := h.options.Allowed[index]
	if waiting, ok := h.waiting[name]; ok {
		if h.joined >= maxJoined {
			h.refuse(ctx, asked, tooManyWaiting(name))
			return
		}
		h.joined++
		h.waiting[name] = append(waiting, asked)
		return
	}
	if h.runs(ctx, name) {
		h.refuse(ctx, asked, alreadyRunning(service))
		return
	}
	if h.addsPastLimit(name) {
		h.forgetStopped(ctx)
	}

	switch {
	case ctx.Err() != nil:
	case h.addsPastLimit(name):
		h.refuse(ctx, asked, tooManyServices(name))
	case h.starts >= maxStarts:
		h.refuse(ctx, asked, tooManyStarts(name))
	default:
		h.start(ctx, asked, service)
	}
}

// runs says whether the service runs now. One that cannot be looked at is left
// to the start to answer for.
func (h *Handler) runs(ctx context.Context, name string) bool {
	ctx, cancel := context.WithTimeout(ctx, lookLimit)
	defer cancel()

	running, err := h.options.Services.ServiceRunning(ctx, name)
	return err == nil && running
}

// addsPastLimit says whether starting the service would make one more added
// service than a run may have.
func (h *Handler) addsPastLimit(name string) bool {
	return !h.added[name] && h.addedOrStarting() >= maxAdded
}

// forgetStopped drops the added services that no longer run, looking at all of
// them within one lookLimit. One that cannot be looked at stays. One being
// started is not looked at, since the look would wait for the start.
func (h *Handler) forgetStopped(ctx context.Context) {
	ctx, cancel := context.WithTimeout(ctx, lookLimit)
	defer cancel()

	for name := range h.added {
		if _, starting := h.waiting[name]; starting {
			continue
		}
		if running, err := h.options.Services.ServiceRunning(ctx, name); err == nil && !running {
			delete(h.added, name)
		}
	}
}

func (h *Handler) addedOrStarting() int {
	count := len(h.added)
	for name := range h.waiting {
		if !h.added[name] {
			count++
		}
	}
	return count
}

func (h *Handler) start(ctx context.Context, asked request, service standards.StackService) {
	h.starts++
	h.waiting[service.Name] = []request{asked}
	h.starting.Go(func() {
		h.outcomes <- outcome{service: service, err: h.options.Services.AddService(ctx, service)}
	})
}

// finish answers every request that waited for the start.
func (h *Handler) finish(ctx context.Context, ended outcome) {
	if ctx.Err() != nil {
		return
	}
	name := ended.service.Name
	waiting := h.waiting[name]
	delete(h.waiting, name)
	h.joined -= len(waiting) - 1

	switch {
	case ended.err == nil:
		h.added[name] = true
		h.options.Log("added the service %s", name)
		for _, asked := range waiting {
			h.reply(ctx, asked, started(ended.service))
		}
	case errors.Is(ended.err, sandbox.ErrAlreadyRunning):
		h.starts--
		for _, asked := range waiting {
			h.refuse(ctx, asked, alreadyRunning(ended.service))
		}
	default:
		delete(h.added, name)
		h.options.Log("could not add the service %s: %v", name, ended.err)
		for _, asked := range waiting {
			h.refuse(ctx, asked, startFailed(name, ended.err))
		}
	}
}

// refuse replies with the refusal, and logs the first of each reason.
func (h *Handler) refuse(ctx context.Context, asked request, why refusal) {
	h.logOnce("refused "+why.reason, "refused a request for a service: %s", why.reason)
	h.reply(ctx, asked, why.payload())
}

// logOnce writes the line the first time its kind comes up, so that an agent
// cannot fill the bench's log.
func (h *Handler) logOnce(kind, format string, args ...any) {
	if h.logged[kind] {
		return
	}
	h.logged[kind] = true
	h.options.Log(format, args...)
}
