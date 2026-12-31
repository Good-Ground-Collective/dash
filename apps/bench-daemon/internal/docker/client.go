package docker

import (
	"bytes"
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"sync"
	"time"
)

const (
	pinnedAPI = "1.44"

	defaultCallTimeout     = 30 * time.Second
	defaultLongCallTimeout = 30 * time.Minute

	maxResponseBytes  = 8 << 20
	maxErrorBodyBytes = 64 << 10
)

var errNoEngine = errors.New("no container engine is listening")

// Client calls the engine on this machine, at the API version it pins. Each call
// opens a connection of its own.
type Client struct {
	// CallTimeout bounds an ordinary call and the opening of an attached
	// stream. Zero means 30 seconds.
	CallTimeout time.Duration
	// LongCallTimeout bounds a pull, a build and a prune. Zero means 30
	// minutes.
	LongCallTimeout time.Duration
	// BuildCancelLimit bounds the wait for the engine to end a build that was
	// stopped. Zero means 10 seconds.
	BuildCancelLimit time.Duration

	sockets Sockets
	http    *http.Client

	mu   sync.Mutex
	used string
	// remembered holds the environment values of the containers created and
	// not yet removed.
	remembered []*rememberedEnv
}

// New answers a Client for the engine found on sockets. No connection is made
// until a call needs one.
func New(sockets Sockets) *Client {
	c := &Client{sockets: sockets}
	c.http = &http.Client{
		Transport: &http.Transport{DialContext: c.dial, DisableKeepAlives: true, DisableCompression: true},
		CheckRedirect: func(*http.Request, []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}
	return c
}

// request is one call of the engine's API.
type request struct {
	op     string
	method string
	path   string
	query  url.Values
	// unversioned leaves the pinned version out of the path, for the calls
	// that must answer on an engine that does not serve it.
	unversioned bool
	contentType string
	body        io.Reader
	// document is sent as the JSON body in place of body.
	document any
	// secrets are masked in whatever the engine says went wrong.
	secrets []string
	// maxBytes is the largest answer read. Zero means 8 MiB.
	maxBytes int
}

func (r request) failure(message string, causes ...error) *Error {
	return &Error{Op: r.op, Message: message, causes: causes}
}

// transportFailure says why the call got no usable answer. The error it was
// given is not kept, since it names the socket or the URL.
func (r request) transportFailure(ctx context.Context, err error) *Error {
	switch {
	case errors.Is(ctx.Err(), context.DeadlineExceeded):
		return r.failure("the engine did not answer in time", context.DeadlineExceeded)
	case ctx.Err() != nil:
		return r.failure("the call was cancelled", ctx.Err())
	case errors.Is(err, ErrPermissionDenied):
		return r.failure(ErrPermissionDenied.Error(), ErrPermissionDenied, ErrUnavailable)
	case errors.Is(err, errNoEngine):
		return r.failure(errNoEngine.Error(), ErrUnavailable)
	default:
		return r.failure("the connection to the engine failed", ErrUnavailable)
	}
}

func (c *Client) newRequest(ctx context.Context, r request) (*http.Request, error) {
	target := url.URL{Scheme: "http", Host: "docker", Path: r.path, RawQuery: r.query.Encode()}
	if !r.unversioned {
		target.Path = "/v" + pinnedAPI + r.path
	}
	body, contentType := r.body, r.contentType
	if r.document != nil {
		encoded, err := json.Marshal(r.document)
		if err != nil {
			return nil, r.failure("the request could not be written")
		}
		body, contentType = bytes.NewReader(encoded), "application/json"
	}
	out, err := http.NewRequestWithContext(ctx, r.method, target.String(), body)
	if err != nil {
		return nil, r.failure("the request could not be written")
	}
	if contentType != "" {
		out.Header.Set("Content-Type", contentType)
	}
	return out, nil
}

// send makes the call and answers the response to one the engine accepted,
// whose body the caller closes. A 304, such as starting a running
// container, is accepted.
func (c *Client) send(ctx context.Context, r request) (*http.Response, error) {
	out, err := c.newRequest(ctx, r)
	if err != nil {
		return nil, err
	}
	response, err := c.http.Do(out)
	if err != nil {
		return nil, r.transportFailure(ctx, err)
	}
	if response.StatusCode/100 == 2 || response.StatusCode == http.StatusNotModified {
		return response, nil
	}
	defer func() { _ = response.Body.Close() }()
	return nil, r.refusal(response)
}

// refusal is the Error for a response the engine refused the call with.
func (r request) refusal(response *http.Response) *Error {
	raw, _ := io.ReadAll(io.LimitReader(response.Body, maxErrorBodyBytes))
	var said struct {
		Message string `json:"message"`
	}
	if err := json.Unmarshal(raw, &said); err != nil || said.Message == "" {
		said.Message = string(raw)
	}
	failure := r.failure(newScrubber(r.secrets).message(said.Message))
	failure.Status = response.StatusCode
	switch response.StatusCode {
	case http.StatusNotFound:
		failure.causes = []error{ErrNotFound}
	case http.StatusConflict:
		failure.causes = []error{ErrConflict}
	}
	if refusesMount(failure.Message) {
		failure.causes = append(failure.causes, ErrMount)
	}
	return failure
}

// refusesMount says whether the engine's message is about something it could
// not mount, which has no status of its own.
func refusesMount(message string) bool {
	message = strings.ToLower(message)
	return slices.ContainsFunc([]string{
		"invalid mount config", "bind source path does not exist", "mounts denied",
		"error mounting", "mount source path",
	}, func(said string) bool { return strings.Contains(message, said) })
}

// call makes an ordinary call within CallTimeout and reads the answer into out,
// unless out is nil.
func (c *Client) call(ctx context.Context, r request, out any) error {
	ctx, cancel := context.WithTimeout(ctx, cmp.Or(c.CallTimeout, defaultCallTimeout))
	defer cancel()
	return c.exchange(ctx, r, out)
}

// exchange is call bounded by ctx alone.
func (c *Client) exchange(ctx context.Context, r request, out any) error {
	response, err := c.send(ctx, r)
	if err != nil {
		return err
	}
	defer func() { _ = response.Body.Close() }()
	if out == nil {
		return nil
	}

	limit := cmp.Or(r.maxBytes, maxResponseBytes)
	raw, err := io.ReadAll(io.LimitReader(response.Body, int64(limit)+1))
	if err != nil {
		return r.transportFailure(ctx, err)
	}
	if len(raw) > limit {
		return r.failure("the engine's answer is too large")
	}
	if err := json.Unmarshal(raw, out); err != nil {
		return r.failure("the engine's answer could not be read")
	}
	return nil
}

func (c *Client) longContext(ctx context.Context) (context.Context, context.CancelFunc) {
	return context.WithTimeout(ctx, cmp.Or(c.LongCallTimeout, defaultLongCallTimeout))
}
