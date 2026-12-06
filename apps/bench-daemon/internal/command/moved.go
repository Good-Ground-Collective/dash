package command

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"sync"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
)

// reprobeEvery is the shortest time between two probes for Mission Control's
// new address while the daemon runs.
const reprobeEvery = time.Minute

// ErrMovedAddress means Mission Control moved to a new address and the bench
// saved it. `run` exits with it so the service manager starts the daemon again
// on the new address; run by hand in the foreground, the person starts it again.
var ErrMovedAddress = errors.New("the bench saved Mission Control's new address " + dash.CurrentAPIURL +
	" and is exiting; start `bench-daemon run` again (an installed service restarts itself)")

func (d *Daemon) now() time.Time {
	if d.Clock != nil {
		return d.Clock()
	}
	return time.Now()
}

// adoptMovedAddress reads the config file afresh and, when its API URL is still
// the old origin, saves Mission Control's new address in its place and keeps
// every other field as the file holds it now. A file whose address is no longer
// the old origin was re-paired or edited while the daemon ran; it is left alone
// and adopted reports false. A file that cannot be read or saved is an error.
func (d *Daemon) adoptMovedAddress() (adopted bool, err error) {
	fresh, err := d.Settings.Load()
	if err != nil {
		return false, fmt.Errorf("read the settings before saving the new address: %w", err)
	}
	if !dash.IsLegacy(fresh.APIURL) {
		return false, nil
	}
	fresh.APIURL = dash.CurrentAPIURL
	if err := d.Settings.Save(fresh); err != nil {
		return false, fmt.Errorf("save the new address %s: %w", dash.CurrentAPIURL, err)
	}
	return true, nil
}

// followMovedAddress returns bench with Mission Control's new address in place
// of the old one when the saved address is the old origin and the new address
// answers as Mission Control. A new address that cannot be saved is still used
// for this run, and the failure is said to out.
func (d *Daemon) followMovedAddress(ctx context.Context, bench pairedBench, out io.Writer) pairedBench {
	if _, moved := dash.ResolveBaseURL(ctx, d.HTTPClient, bench.settings.APIURL); !moved {
		return bench
	}

	_, saveErr := d.adoptMovedAddress()
	bench.settings.APIURL = dash.CurrentAPIURL
	if saveErr != nil {
		_, _ = fmt.Fprintf(out, "Mission Control moved to %s, but the bench could not save it: %v\n", dash.CurrentAPIURL, saveErr)
		return bench
	}
	_, _ = fmt.Fprintf(out, "Mission Control moved to %s; the bench saved it as its address.\n", dash.CurrentAPIURL)
	return bench
}

// watchForMove returns bench with an HTTP client that notices requests to the
// old Mission Control address failing at the transport or answered as a route
// that no longer exists, and then looks for the new address. When it finds it,
// it saves it and calls stop with ErrMovedAddress. ctx is the daemon's serve
// context: the watcher probes under it, not under a request's context, and
// stops probing once it is done. A bench at any other address keeps the
// Daemon's client.
func (d *Daemon) watchForMove(ctx context.Context, bench pairedBench, out io.Writer, stop context.CancelCauseFunc) pairedBench {
	if !dash.IsLegacy(bench.settings.APIURL) {
		return bench
	}

	client := http.Client{}
	if d.HTTPClient != nil {
		client = *d.HTTPClient
	}
	next := client.Transport
	if next == nil {
		next = http.DefaultTransport
	}
	client.Transport = &movedWatcher{ctx: ctx, daemon: d, bench: bench, out: out, stop: stop, next: next}
	bench.http = &client
	return bench
}

// movedWatcher passes requests on and, when one fails to reach the old
// Mission Control address or is answered 404, 421 or 502, probes for the new
// one, at most once a minute. A connection kept alive through the move reaches
// the proxy without its route and gets those statuses instead of a transport
// failure.
type movedWatcher struct {
	ctx    context.Context
	daemon *Daemon
	bench  pairedBench
	out    io.Writer
	stop   context.CancelCauseFunc
	next   http.RoundTripper

	mu     sync.Mutex
	probed time.Time
	moved  bool
}

// RoundTrip sends request and reports a transport failure or a moved-route
// status to the watcher. The response is returned untouched.
func (w *movedWatcher) RoundTrip(request *http.Request) (*http.Response, error) {
	response, err := w.next.RoundTrip(request)
	if w.suggestsMove(response, err) && w.ctx.Err() == nil {
		w.lookForNewAddress()
	}
	return response, err
}

func (w *movedWatcher) suggestsMove(response *http.Response, err error) bool {
	if err != nil {
		return true
	}
	switch response.StatusCode {
	case http.StatusNotFound, http.StatusMisdirectedRequest, http.StatusBadGateway:
		return true
	}
	return false
}

func (w *movedWatcher) lookForNewAddress() {
	w.mu.Lock()
	defer w.mu.Unlock()

	now := w.daemon.now()
	if w.moved || (!w.probed.IsZero() && now.Sub(w.probed) < reprobeEvery) {
		return
	}
	w.probed = now

	if _, found := dash.ResolveBaseURL(w.ctx, w.daemon.HTTPClient, w.bench.settings.APIURL); !found {
		return
	}
	adopted, err := w.daemon.adoptMovedAddress()
	if err != nil {
		_, _ = fmt.Fprintf(w.out, "Mission Control moved to %s, but the bench could not save it, will try again: %v\n", dash.CurrentAPIURL, err)
		return
	}
	w.moved = true
	if adopted {
		_, _ = fmt.Fprintf(w.out, "Mission Control moved to %s; the bench saved it and is exiting so its service restarts on the new address.\n", dash.CurrentAPIURL)
	} else {
		_, _ = fmt.Fprintf(w.out, "Mission Control moved to %s; the settings changed while the bench ran, so it left them as they are and is exiting to read them.\n", dash.CurrentAPIURL)
	}
	w.stop(ErrMovedAddress)
}
