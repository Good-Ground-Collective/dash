package command_test

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/url"
	"os"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/command"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dashtest"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sampling"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/settings"
)

const (
	oldHost    = "api.dash.doublel.studio"
	newHost    = "dash.doublel.studio"
	healthJSON = `{"status":"ok","checks":{"database":{"status":"ok"}}}`
	webApp404  = "<html><body><h1>404</h1></body></html>"
)

type sentRequest struct {
	host, path, authorization string
}

// network is the internet as the bench sees it around the move: the old host
// either reaches the fake Dash or fails at the transport, and the new host's
// health check answers as a probe function says. The new host's other paths
// reach the fake Dash with the /mc prefix removed.
type network struct {
	server *dashtest.Server
	probe  func(attempt int) bool

	mu           sync.Mutex
	requests     []sentRequest
	probes       int
	oldHostOut   bool
	oldHostHangs bool
	oldHostCode  int
}

func newNetwork(server *dashtest.Server, probe func(attempt int) bool) *network {
	return &network{server: server, probe: probe}
}

func (n *network) client() *http.Client { return &http.Client{Transport: n} }

func (n *network) setOldHostOut(out bool) {
	n.mu.Lock()
	defer n.mu.Unlock()
	n.oldHostOut = out
}

func (n *network) setOldHostCode(code int) {
	n.mu.Lock()
	defer n.mu.Unlock()
	n.oldHostCode = code
}

func (n *network) sent() []sentRequest {
	n.mu.Lock()
	defer n.mu.Unlock()
	return slices.Clone(n.requests)
}

func (n *network) probeCount() int {
	n.mu.Lock()
	defer n.mu.Unlock()
	return n.probes
}

func (n *network) count(match func(sentRequest) bool) int {
	return len(slices.DeleteFunc(n.sent(), func(r sentRequest) bool { return !match(r) }))
}

func (n *network) RoundTrip(request *http.Request) (*http.Response, error) {
	sent := sentRequest{host: request.URL.Host, path: request.URL.Path, authorization: request.Header.Get("Authorization")}

	n.mu.Lock()
	n.requests = append(n.requests, sent)
	isProbe := sent.host == newHost && sent.path == "/mc/healthz"
	if isProbe {
		n.probes++
	}
	attempt, out, hangs, code := n.probes, n.oldHostOut, n.oldHostHangs, n.oldHostCode
	n.mu.Unlock()

	switch {
	case isProbe && n.probe(attempt):
		return respond(request, http.StatusOK, "application/json", healthJSON), nil
	case isProbe:
		return respond(request, http.StatusNotFound, "text/html", webApp404), nil
	case sent.host == oldHost && hangs:
		<-request.Context().Done()
		return nil, request.Context().Err()
	case sent.host == oldHost && out:
		return nil, errors.New("tls: failed to verify certificate")
	case sent.host == oldHost && code != 0:
		return respond(request, code, "text/html", webApp404), nil
	case sent.host == oldHost:
		return n.forward(request, request.URL.Path)
	case sent.host == newHost && strings.HasPrefix(sent.path, "/mc/"):
		return n.forward(request, strings.TrimPrefix(sent.path, "/mc"))
	default:
		return nil, errors.New("unexpected request to " + request.URL.String())
	}
}

func (n *network) forward(request *http.Request, path string) (*http.Response, error) {
	target, err := url.Parse(n.server.URL)
	if err != nil {
		return nil, err
	}
	forwarded := request.Clone(request.Context())
	forwarded.URL.Scheme = target.Scheme
	forwarded.URL.Host = target.Host
	forwarded.URL.Path = path
	forwarded.URL.RawPath = ""
	forwarded.Host = target.Host
	return http.DefaultTransport.RoundTrip(forwarded)
}

func respond(request *http.Request, status int, contentType, body string) *http.Response {
	return &http.Response{
		StatusCode: status,
		Header:     http.Header{"Content-Type": {contentType}},
		Body:       io.NopCloser(strings.NewReader(body)),
		Request:    request,
	}
}

func never(int) bool  { return false }
func always(int) bool { return true }

func pairedAt(t *testing.T, apiURL string, net *network) bench {
	t.Helper()

	b := newBench(t, net.server)
	b.daemon.HTTPClient = net.client()
	b.keys.key = secretKey
	off := false
	if err := b.daemon.Settings.Save(settings.Settings{APIURL: apiURL, BenchID: "bench-7", AutoUpdate: &off}); err != nil {
		t.Fatalf("Save() failed: %v", err)
	}
	return b
}

func savedSettings(t *testing.T, b bench) settings.Settings {
	t.Helper()

	saved, err := b.daemon.Settings.Load()
	if err != nil {
		t.Fatalf("Load() failed: %v", err)
	}
	return saved
}

func serveUntil(t *testing.T, b bench, ready func() bool) error {
	t.Helper()

	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	served := make(chan error, 1)
	go func() { served <- b.daemon.Serve(ctx) }()

	waitFor(t, "the daemon to be ready", ready)
	cancel()
	return <-served
}

func TestServeFollowsMissionControlToItsNewAddress(t *testing.T) {
	server := newServer(t, dashtest.Options{})
	net := newNetwork(server, always)
	b := pairedAt(t, dash.LegacyAPIURL+"/", net)

	err := serveUntil(t, b, func() bool {
		return net.count(func(r sentRequest) bool { return r.path == "/mc/api/benches/bench-7/config" }) > 0
	})
	if err != nil {
		t.Fatalf("Serve() failed: %v", err)
	}

	saved := savedSettings(t, b)
	if saved.APIURL != dash.CurrentAPIURL {
		t.Errorf("saved API URL = %q, want %q", saved.APIURL, dash.CurrentAPIURL)
	}
	if saved.BenchID != "bench-7" || !saved.AutoUpdateOff() {
		t.Errorf("saved settings = %+v, want bench id and autoUpdate kept", saved)
	}
	info, err := os.Stat(b.daemon.Settings.Path())
	if err != nil {
		t.Fatal(err)
	}
	if info.Mode().Perm() != 0o600 {
		t.Errorf("config file mode = %v, want 0600", info.Mode().Perm())
	}
	if got := net.count(func(r sentRequest) bool { return r.host == oldHost }); got != 0 {
		t.Errorf("requests to the old host = %d, want 0", got)
	}
	probes := slices.DeleteFunc(net.sent(), func(r sentRequest) bool { return r.path != "/mc/healthz" })
	if len(probes) != 1 || probes[0].authorization != "" {
		t.Errorf("probes = %+v, want exactly one and none carrying an Authorization header", probes)
	}
	if got := strings.Count(b.out.String(), "Mission Control moved to "+dash.CurrentAPIURL); got != 1 {
		t.Errorf("announcements of the move = %d, want 1:\n%s", got, b.out.String())
	}
}

func TestServeKeepsTheOldAddressWhileTheWebAppAnswersTheProbe(t *testing.T) {
	server := newServer(t, dashtest.Options{})
	net := newNetwork(server, never)
	b := pairedAt(t, dash.LegacyAPIURL, net)

	err := serveUntil(t, b, func() bool {
		return net.count(func(r sentRequest) bool { return r.path == "/api/benches/bench-7/config" }) > 0
	})
	if err != nil {
		t.Fatalf("Serve() failed: %v", err)
	}

	if got := savedSettings(t, b).APIURL; got != dash.LegacyAPIURL {
		t.Errorf("saved API URL = %q, want it kept as %q", got, dash.LegacyAPIURL)
	}
	if got := net.count(func(r sentRequest) bool { return r.host == newHost && r.path != "/mc/healthz" }); got != 0 {
		t.Errorf("non-probe requests to the new host = %d, want 0", got)
	}
}

func TestServeNeverProbesAnotherAddress(t *testing.T) {
	server := newServer(t, dashtest.Options{})
	counted := &network{server: server, probe: always}
	b := newBench(t, server)
	b.keys.key = secretKey
	b.daemon.HTTPClient = &http.Client{Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
		counted.mu.Lock()
		counted.requests = append(counted.requests, sentRequest{host: r.URL.Host, path: r.URL.Path})
		counted.mu.Unlock()
		return http.DefaultTransport.RoundTrip(r)
	})}
	if err := b.daemon.Settings.Save(settings.Settings{APIURL: server.URL, BenchID: "bench-7"}); err != nil {
		t.Fatal(err)
	}

	err := serveUntil(t, b, func() bool {
		return counted.count(func(r sentRequest) bool { return strings.HasSuffix(r.path, "/config") }) > 0
	})
	if err != nil {
		t.Fatalf("Serve() failed: %v", err)
	}

	if got := counted.count(func(r sentRequest) bool { return strings.HasSuffix(r.path, "healthz") }); got != 0 {
		t.Errorf("probe requests = %d, want none", got)
	}
	if got := savedSettings(t, b).APIURL; got != server.URL {
		t.Errorf("saved API URL = %q, want it untouched at %q", got, server.URL)
	}
}

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestServeMovesAfterTransportFailuresAndExitsOnce(t *testing.T) {
	server := newServer(t, dashtest.Options{})
	var cutover atomic.Bool
	net := newNetwork(server, func(int) bool { return cutover.Load() })
	net.setOldHostOut(true)
	b := pairedAt(t, dash.LegacyAPIURL, net)
	b.daemon.Timing = sampling.Timing{MinBackoff: time.Millisecond, MaxBackoff: 2 * time.Millisecond}
	var clock atomic.Int64
	start := time.Date(2026, 12, 5, 12, 0, 0, 0, time.UTC)
	b.daemon.Clock = func() time.Time { return start.Add(time.Duration(clock.Load())) }

	served := make(chan error, 1)
	go func() { served <- b.daemon.Serve(t.Context()) }()

	waitFor(t, "a probe after the first transport failure", func() bool { return net.probeCount() >= 2 })
	waitFor(t, "several failed requests to the old host", func() bool {
		return net.count(func(r sentRequest) bool { return r.host == oldHost }) >= 5
	})
	if got := net.probeCount(); got != 2 {
		t.Fatalf("probes within a minute of the last one = %d, want 2 (the start and one after the failures)", got)
	}
	if got := savedSettings(t, b).APIURL; got != dash.LegacyAPIURL {
		t.Fatalf("saved API URL = %q before the cutover, want it kept", got)
	}

	cutover.Store(true)
	clock.Store(int64(61 * time.Second))

	select {
	case err := <-served:
		if !errors.Is(err, command.ErrMovedAddress) {
			t.Fatalf("Serve() = %v, want ErrMovedAddress", err)
		}
	case <-time.After(20 * time.Second):
		t.Fatal("Serve() did not exit after the move")
	}
	if got := savedSettings(t, b); got.APIURL != dash.CurrentAPIURL || got.BenchID != "bench-7" || !got.AutoUpdateOff() {
		t.Errorf("saved settings = %+v, want the new address with the other fields kept", got)
	}
	if got := strings.Count(b.out.String(), "Mission Control moved to "+dash.CurrentAPIURL); got != 1 {
		t.Errorf("announcements of the move = %d, want 1:\n%s", got, b.out.String())
	}
}

func TestServeMovesWhenTheOldHostAnswersAMovedRouteStatus(t *testing.T) {
	for _, code := range []int{http.StatusNotFound, http.StatusMisdirectedRequest, http.StatusBadGateway} {
		t.Run(http.StatusText(code), func(t *testing.T) {
			server := newServer(t, dashtest.Options{})
			net := newNetwork(server, func(attempt int) bool { return attempt >= 2 })
			net.setOldHostCode(code)
			b := pairedAt(t, dash.LegacyAPIURL, net)
			b.daemon.Timing = sampling.Timing{MinBackoff: time.Millisecond, MaxBackoff: 2 * time.Millisecond}

			served := make(chan error, 1)
			go func() { served <- b.daemon.Serve(t.Context()) }()

			var err error
			select {
			case err = <-served:
			case <-time.After(20 * time.Second):
				t.Fatalf("Serve() did not exit after a %d from the old host", code)
			}
			if !errors.Is(err, command.ErrMovedAddress) {
				t.Fatalf("Serve() = %v after a %d from the old host, want ErrMovedAddress", err, code)
			}
			if got := net.count(func(r sentRequest) bool { return r.host == oldHost }); got == 0 {
				t.Errorf("requests to the old host = 0, want the one answered %d before the probe", code)
			}
			if got := net.probeCount(); got != 2 {
				t.Errorf("probes = %d, want 2 (the start and one after the %d)", got, code)
			}
			if got := savedSettings(t, b).APIURL; got != dash.CurrentAPIURL {
				t.Errorf("saved API URL = %q, want %q", got, dash.CurrentAPIURL)
			}
		})
	}
}

func TestServeLimitsProbesAfterMovedRouteStatuses(t *testing.T) {
	server := newServer(t, dashtest.Options{})
	net := newNetwork(server, never)
	net.setOldHostCode(http.StatusBadGateway)
	b := pairedAt(t, dash.LegacyAPIURL, net)
	b.daemon.Timing = sampling.Timing{MinBackoff: time.Millisecond, MaxBackoff: 2 * time.Millisecond}
	b.daemon.Clock = func() time.Time { return time.Date(2026, 12, 5, 12, 0, 0, 0, time.UTC) }

	err := serveUntil(t, b, func() bool {
		return net.count(func(r sentRequest) bool { return r.host == oldHost }) >= 5
	})
	if err != nil {
		t.Fatalf("Serve() failed: %v", err)
	}

	if got := net.probeCount(); got != 2 {
		t.Errorf("probes within a minute = %d, want 2 (the start and one after the first 502)", got)
	}
}

func TestServeIgnoresMovedRouteStatusesAtAnotherAddress(t *testing.T) {
	server := newServer(t, dashtest.Options{})
	counted := &network{server: server, probe: always}
	b := newBench(t, server)
	b.keys.key = secretKey
	b.daemon.HTTPClient = &http.Client{Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
		counted.mu.Lock()
		counted.requests = append(counted.requests, sentRequest{host: r.URL.Host, path: r.URL.Path})
		counted.mu.Unlock()
		return respond(r, http.StatusBadGateway, "text/html", webApp404), nil
	})}
	if err := b.daemon.Settings.Save(settings.Settings{APIURL: server.URL, BenchID: "bench-7"}); err != nil {
		t.Fatal(err)
	}
	b.daemon.Timing = sampling.Timing{MinBackoff: time.Millisecond, MaxBackoff: 2 * time.Millisecond}

	err := serveUntil(t, b, func() bool {
		return counted.count(func(r sentRequest) bool { return strings.HasSuffix(r.path, "/config") }) >= 3
	})
	if err != nil {
		t.Fatalf("Serve() failed: %v", err)
	}

	if got := counted.count(func(r sentRequest) bool { return strings.HasSuffix(r.path, "healthz") }); got != 0 {
		t.Errorf("probe requests = %d, want none", got)
	}
	if got := savedSettings(t, b).APIURL; got != server.URL {
		t.Errorf("saved API URL = %q, want it untouched at %q", got, server.URL)
	}
}

func serveThroughMove(t *testing.T, b bench, net *network, edit func()) error {
	t.Helper()

	net.setOldHostOut(true)
	var cutover atomic.Bool
	net.probe = func(int) bool { return cutover.Load() }
	b.daemon.Timing = sampling.Timing{MinBackoff: time.Millisecond, MaxBackoff: 2 * time.Millisecond}
	var clock atomic.Int64
	start := time.Date(2026, 12, 5, 12, 0, 0, 0, time.UTC)
	b.daemon.Clock = func() time.Time { return start.Add(time.Duration(clock.Load())) }

	served := make(chan error, 1)
	go func() { served <- b.daemon.Serve(t.Context()) }()

	waitFor(t, "a probe after the first transport failure", func() bool { return net.probeCount() >= 2 })
	edit()
	cutover.Store(true)
	clock.Store(int64(61 * time.Second))

	select {
	case err := <-served:
		return err
	case <-time.After(20 * time.Second):
		t.Fatal("Serve() did not exit after the move")
		return nil
	}
}

func TestServeKeepsSettingsChangedWhileRunningWhenItMoves(t *testing.T) {
	server := newServer(t, dashtest.Options{})
	net := newNetwork(server, never)
	b := pairedAt(t, dash.LegacyAPIURL, net)

	err := serveThroughMove(t, b, net, func() {
		on := true
		if err := b.daemon.Settings.Save(settings.Settings{APIURL: dash.LegacyAPIURL, BenchID: "bench-8", AutoUpdate: &on}); err != nil {
			t.Fatalf("Save() failed: %v", err)
		}
	})

	if !errors.Is(err, command.ErrMovedAddress) {
		t.Fatalf("Serve() = %v, want ErrMovedAddress", err)
	}
	got := savedSettings(t, b)
	if got.APIURL != dash.CurrentAPIURL || got.BenchID != "bench-8" || got.AutoUpdateOff() {
		t.Errorf("saved settings = %+v, want the new address with the new bench id and autoUpdate kept", got)
	}
	info, err := os.Stat(b.daemon.Settings.Path())
	if err != nil {
		t.Fatal(err)
	}
	if info.Mode().Perm() != 0o600 {
		t.Errorf("config file mode = %v, want 0600", info.Mode().Perm())
	}
}

func TestServeLeavesARepairedConfigAloneWhenItMoves(t *testing.T) {
	server := newServer(t, dashtest.Options{})
	net := newNetwork(server, never)
	b := pairedAt(t, dash.LegacyAPIURL, net)

	var edited []byte
	err := serveThroughMove(t, b, net, func() {
		if err := b.daemon.Settings.Save(settings.Settings{APIURL: "https://elsewhere.example.com", BenchID: "bench-9"}); err != nil {
			t.Fatalf("Save() failed: %v", err)
		}
		var readErr error
		if edited, readErr = os.ReadFile(b.daemon.Settings.Path()); readErr != nil {
			t.Fatal(readErr)
		}
	})

	if !errors.Is(err, command.ErrMovedAddress) {
		t.Fatalf("Serve() = %v, want ErrMovedAddress", err)
	}
	after, readErr := os.ReadFile(b.daemon.Settings.Path())
	if readErr != nil {
		t.Fatal(readErr)
	}
	if string(after) != string(edited) {
		t.Errorf("config file = %q, want it byte-identical to %q", after, edited)
	}
}

func TestPairResolvesTheOldAddressToTheNewOne(t *testing.T) {
	server := newServer(t, dashtest.Options{})
	net := newNetwork(server, always)
	b := newBench(t, server)
	b.daemon.HTTPClient = net.client()

	if err := b.daemon.Pair(t.Context(), dash.LegacyAPIURL); err != nil {
		t.Fatalf("Pair() failed: %v", err)
	}

	if got := savedSettings(t, b).APIURL; got != dash.CurrentAPIURL {
		t.Errorf("saved API URL = %q, want %q", got, dash.CurrentAPIURL)
	}
	if got := net.count(func(r sentRequest) bool { return r.host == oldHost }); got != 0 {
		t.Errorf("requests to the old host = %d, want 0", got)
	}
	if got := net.count(func(r sentRequest) bool { return r.path == "/mc/api/auth/device/code" }); got != 1 {
		t.Errorf("code requests to the new address = %d, want 1", got)
	}
	for _, r := range net.sent() {
		if r.path == "/mc/healthz" && r.authorization != "" {
			t.Errorf("probe carried Authorization %q, want none", r.authorization)
		}
	}
}

func TestPairKeepsTheOldAddressWhileTheWebAppAnswersTheProbe(t *testing.T) {
	server := newServer(t, dashtest.Options{})
	net := newNetwork(server, never)
	b := newBench(t, server)
	b.daemon.HTTPClient = net.client()

	if err := b.daemon.Pair(t.Context(), dash.LegacyAPIURL); err != nil {
		t.Fatalf("Pair() failed: %v", err)
	}

	if got := savedSettings(t, b).APIURL; got != dash.LegacyAPIURL {
		t.Errorf("saved API URL = %q, want %q", got, dash.LegacyAPIURL)
	}
}

func TestStatusReportsTheSavedAddressWithoutProbing(t *testing.T) {
	server := newServer(t, dashtest.Options{})
	net := newNetwork(server, always)
	b := pairedAt(t, dash.LegacyAPIURL, net)

	if err := b.daemon.Status(t.Context()); err != nil {
		t.Fatalf("Status() failed: %v", err)
	}

	if want := "with " + dash.LegacyAPIURL + "."; !strings.Contains(b.out.String(), want) {
		t.Errorf("Status() output = %q, want it to contain %q", b.out.String(), want)
	}
	if got := net.probeCount(); got != 0 {
		t.Errorf("probes = %d, want 0", got)
	}
}

// hangOldHost makes requests to the old host wait for their own context to end
// and fail with its error, as an unresponsive host does under a request deadline.
func (n *network) hangOldHost() {
	n.mu.Lock()
	defer n.mu.Unlock()
	n.oldHostHangs = true
}

func TestServeMovesWhenTheOldHostFailsOnARequestDeadline(t *testing.T) {
	server := newServer(t, dashtest.Options{})
	var cutover atomic.Bool
	net := newNetwork(server, func(int) bool { return cutover.Load() })
	net.hangOldHost()
	b := pairedAt(t, dash.LegacyAPIURL, net)
	b.daemon.HTTPClient = &http.Client{Transport: net, Timeout: 20 * time.Millisecond}
	b.daemon.Timing = sampling.Timing{MinBackoff: time.Millisecond, MaxBackoff: 2 * time.Millisecond}
	var clock atomic.Int64
	start := time.Date(2026, 12, 5, 12, 0, 0, 0, time.UTC)
	b.daemon.Clock = func() time.Time { return start.Add(time.Duration(clock.Load())) }

	served := make(chan error, 1)
	go func() { served <- b.daemon.Serve(t.Context()) }()

	waitFor(t, "a probe after a request to the old host timed out", func() bool { return net.probeCount() >= 2 })
	cutover.Store(true)
	clock.Store(int64(61 * time.Second))

	select {
	case err := <-served:
		if !errors.Is(err, command.ErrMovedAddress) {
			t.Fatalf("Serve() = %v, want ErrMovedAddress", err)
		}
	case <-time.After(20 * time.Second):
		t.Fatal("Serve() did not exit after the move")
	}
	if got := savedSettings(t, b).APIURL; got != dash.CurrentAPIURL {
		t.Errorf("saved API URL = %q, want %q", got, dash.CurrentAPIURL)
	}
}

func TestServeDoesNotProbeAfterItsContextIsCancelled(t *testing.T) {
	server := newServer(t, dashtest.Options{})
	net := newNetwork(server, never)
	net.hangOldHost()
	b := pairedAt(t, dash.LegacyAPIURL, net)

	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	served := make(chan error, 1)
	go func() { served <- b.daemon.Serve(ctx) }()

	waitFor(t, "a request to the old host", func() bool {
		return net.count(func(r sentRequest) bool { return r.host == oldHost }) > 0
	})
	cancel()
	<-served

	if got := net.probeCount(); got != 1 {
		t.Errorf("probes = %d, want only the one at startup", got)
	}
}
