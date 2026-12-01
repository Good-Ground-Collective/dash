package pairing

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

const (
	maxAnswerBytes = 1 << 20
	maxRetryWait   = 60 * time.Second
)

// WaitFunc pauses for d, or returns early with the context's error.
type WaitFunc func(ctx context.Context, d time.Duration) error

// Options configures a Client.
type Options struct {
	// BaseURL is where Mission Control is served.
	BaseURL string

	// HTTPClient sends the requests. It defaults to http.DefaultClient.
	HTTPClient *http.Client

	// Wait pauses between polls. It defaults to a timer that stops with the context.
	Wait WaitFunc
}

// Client runs the device-code flow against Dash.
type Client struct {
	codeURL string
	keyURL  string
	http    *http.Client
	wait    WaitFunc
}

// New returns a Client for the Dash at options.BaseURL.
func New(options Options) (*Client, error) {
	base, err := url.Parse(options.BaseURL)
	if err != nil || (base.Scheme != "http" && base.Scheme != "https") || base.Host == "" {
		return nil, fmt.Errorf("API URL %q must be an http or https address", options.BaseURL)
	}

	httpClient := options.HTTPClient
	if httpClient == nil {
		httpClient = http.DefaultClient
	}
	wait := options.Wait
	if wait == nil {
		wait = waitWithTimer
	}

	return &Client{
		codeURL: base.JoinPath("api/auth/device/code").String(),
		keyURL:  base.JoinPath("api/auth/bench-pairing/key").String(),
		http:    httpClient,
		wait:    wait,
	}, nil
}

// RequestCode asks Dash for a device code to show the person.
func (c *Client) RequestCode(ctx context.Context) (DeviceCode, error) {
	status, body, _, err := c.post(ctx, c.codeURL, codeRequest{ClientID: benchDaemonClientID})
	if err != nil {
		return DeviceCode{}, err
	}
	if status != http.StatusOK {
		return DeviceCode{}, fmt.Errorf("request a pairing code: %w: status %d", ErrUnexpectedAnswer, status)
	}

	var code DeviceCode
	if err := json.Unmarshal(body, &code); err != nil {
		return DeviceCode{}, fmt.Errorf("read the pairing code: %w: %w", ErrUnexpectedAnswer, err)
	}
	if code.DeviceCode == "" || code.UserCode == "" || code.VerificationURI == "" {
		return DeviceCode{}, fmt.Errorf("read the pairing code: %w: missing fields", ErrUnexpectedAnswer)
	}
	return code, nil
}

// CollectKey polls Dash until the person approves the code, and returns the
// key. It gives up with ErrDenied, ErrExpired or ErrInvalidGrant when Dash says
// the code is no use, and with ErrExpired when the code's lifetime passes.
// A 429, whatever its body, slows polling: the next wait lasts at least the
// seconds the answer's Retry-After asks for, and without one polling slows by
// the same step as for slow_down. Transport errors and 5xx answers without a flow error are retried with a
// growing wait until then.
func (c *Client) CollectKey(ctx context.Context, code DeviceCode) (Paired, error) {
	lifetime := time.Duration(code.ExpiresIn) * time.Second
	if lifetime <= 0 {
		lifetime = 15 * time.Minute
	}
	pollCtx, cancel := context.WithTimeout(ctx, lifetime)
	defer cancel()

	interval := time.Duration(code.Interval) * time.Second
	if interval <= 0 {
		interval = defaultInterval
	}

	failures := 0
	var pause time.Duration
	for {
		if err := c.wait(pollCtx, max(backoff(interval, failures), pause)); err != nil {
			return Paired{}, c.stopped(ctx, err)
		}

		poll, err := c.pollOnce(pollCtx, code.DeviceCode)
		if err != nil {
			return Paired{}, c.stopped(ctx, err)
		}
		if poll.approved {
			return poll.paired, nil
		}
		if poll.retry {
			failures++
			continue
		}
		failures = 0
		interval += poll.slowDown
		pause = poll.pause
	}
}

// backoff is how long to wait before the next poll: the interval Dash asked
// for, doubled for each poll in a row that failed to get an answer, up to
// maxRetryWait.
func backoff(interval time.Duration, failures int) time.Duration {
	wait := interval
	for range failures {
		wait *= 2
		if wait >= maxRetryWait {
			return max(interval, maxRetryWait)
		}
	}
	return wait
}

func (c *Client) stopped(parent context.Context, err error) error {
	if parent.Err() == nil && errors.Is(err, context.DeadlineExceeded) {
		return ErrExpired
	}
	return err
}

type pollResult struct {
	approved bool
	paired   Paired
	slowDown time.Duration

	// pause is the least the next wait should be, when Dash throttled the poll
	// and said how long to stay away.
	pause time.Duration

	// retry means Dash could not be reached or failed without a flow answer, so
	// the same poll should be tried again after a longer wait.
	retry bool
}

func (c *Client) pollOnce(ctx context.Context, deviceCode string) (pollResult, error) {
	request := keyRequest{GrantType: deviceGrantType, DeviceCode: deviceCode, ClientID: benchDaemonClientID}
	status, body, header, err := c.post(ctx, c.keyURL, request)
	if err != nil {
		if ctx.Err() != nil {
			return pollResult{}, err
		}
		return pollResult{retry: true}, nil
	}
	if status == http.StatusOK {
		paired, err := readPaired(body)
		return pollResult{approved: true, paired: paired}, err
	}
	if status == http.StatusTooManyRequests {
		return throttled(header), nil
	}

	var refused refusal
	if err := json.Unmarshal(body, &refused); err != nil || refused.Error == "" {
		if status >= http.StatusInternalServerError {
			return pollResult{retry: true}, nil
		}
		return pollResult{}, fmt.Errorf("collect the bench key: %w: status %d", ErrUnexpectedAnswer, status)
	}

	switch refused.Error {
	case "authorization_pending":
		return pollResult{}, nil
	case "slow_down":
		return pollResult{slowDown: slowDownStep}, nil
	case "access_denied":
		if refused.Description != "" {
			return pollResult{}, fmt.Errorf("%w: %s", ErrDenied, refused.Description)
		}
		return pollResult{}, ErrDenied
	case "expired_token":
		return pollResult{}, ErrExpired
	case "invalid_grant":
		return pollResult{}, ErrInvalidGrant
	default:
		return pollResult{}, fmt.Errorf("collect the bench key: %w: %s", ErrUnexpectedAnswer, refused.Error)
	}
}

// throttled is how to carry on after a 429: stay away for the seconds Retry-After
// names, up to maxRetryWait, or poll slower by slowDownStep without one. Dash's
// own limiter names its wait in X-Retry-After.
func throttled(header http.Header) pollResult {
	for _, name := range []string{"Retry-After", "X-Retry-After"} {
		seconds, err := strconv.Atoi(strings.TrimSpace(header.Get(name)))
		if err == nil && seconds >= 0 {
			return pollResult{pause: min(time.Duration(seconds)*time.Second, maxRetryWait)}
		}
	}
	return pollResult{slowDown: slowDownStep}
}

func readPaired(body []byte) (Paired, error) {
	var paired Paired
	if err := json.Unmarshal(body, &paired); err != nil {
		return Paired{}, fmt.Errorf("read the bench key answer: %w: %w", ErrUnexpectedAnswer, err)
	}
	if paired.APIKey == "" || paired.BenchID == "" {
		return Paired{}, fmt.Errorf("read the bench key answer: %w: missing fields", ErrUnexpectedAnswer)
	}
	return paired, nil
}

func (c *Client) post(ctx context.Context, target string, payload any) (int, []byte, http.Header, error) {
	encoded, err := json.Marshal(payload)
	if err != nil {
		return 0, nil, nil, fmt.Errorf("encode request: %w", err)
	}

	request, err := http.NewRequestWithContext(ctx, http.MethodPost, target, bytes.NewReader(encoded))
	if err != nil {
		return 0, nil, nil, fmt.Errorf("build request: %w", err)
	}
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Accept", "application/json")

	response, err := c.http.Do(request)
	if err != nil {
		return 0, nil, nil, fmt.Errorf("reach Dash: %w", err)
	}
	defer func() { _ = response.Body.Close() }()

	body, err := io.ReadAll(io.LimitReader(response.Body, maxAnswerBytes))
	if err != nil {
		return 0, nil, nil, fmt.Errorf("read the answer from Dash: %w", err)
	}
	return response.StatusCode, body, response.Header, nil
}

func waitWithTimer(ctx context.Context, d time.Duration) error {
	timer := time.NewTimer(d)
	defer timer.Stop()

	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-timer.C:
		return nil
	}
}
