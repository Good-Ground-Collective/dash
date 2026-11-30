// Package dash is how a paired bench talks to Dash: it signs requests with the
// bench's key and reads the messages Dash sends back as the standards package's types.
package dash

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"

	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const maxAnswerBytes = 1 << 20

// ErrKeyRejected means Dash does not accept the bench's key: it was revoked,
// replaced by a newer pairing, or belongs to another bench.
var ErrKeyRejected = errors.New("Dash rejected the bench key")

// StatusError is an answer from Dash that is neither success nor a rejected key.
type StatusError struct {
	Path   string
	Status int
}

// Error names the path and status Dash answered with.
func (e *StatusError) Error() string {
	return fmt.Sprintf("Dash answered %s with status %d", e.Path, e.Status)
}

// Client sends a bench's requests to Dash.
type Client struct {
	base *url.URL
	http *http.Client
}

// New returns a Client for the Dash at baseURL. A nil httpClient means http.DefaultClient.
func New(baseURL string, httpClient *http.Client) (*Client, error) {
	base, err := url.Parse(baseURL)
	if err != nil || (base.Scheme != "http" && base.Scheme != "https") || base.Host == "" {
		return nil, fmt.Errorf("API URL %q must be an http or https address", baseURL)
	}
	if httpClient == nil {
		httpClient = http.DefaultClient
	}
	return &Client{base: base, http: httpClient}, nil
}

// FetchBenchConfig asks Dash what the bench should watch, authenticating with
// key. goos is the bench's operating system, `darwin` or `linux`. It returns
// ErrKeyRejected when Dash refuses the key.
func (c *Client) FetchBenchConfig(ctx context.Context, benchID, key, goos string) (standards.BenchConfigV1, error) {
	target := c.base.JoinPath("api/benches", benchID, "config")
	target.RawQuery = url.Values{"os": {goos}}.Encode()

	request, err := http.NewRequestWithContext(ctx, http.MethodGet, target.String(), nil)
	if err != nil {
		return standards.BenchConfigV1{}, fmt.Errorf("build request: %w", err)
	}
	request.Header.Set("Authorization", "Bearer "+key)
	request.Header.Set("Accept", "application/json")

	response, err := c.http.Do(request)
	if err != nil {
		return standards.BenchConfigV1{}, fmt.Errorf("reach Dash: %w", err)
	}
	defer func() { _ = response.Body.Close() }()

	if response.StatusCode == http.StatusUnauthorized || response.StatusCode == http.StatusForbidden {
		return standards.BenchConfigV1{}, ErrKeyRejected
	}
	if response.StatusCode != http.StatusOK {
		return standards.BenchConfigV1{}, &StatusError{Path: target.Path, Status: response.StatusCode}
	}

	var config standards.BenchConfigV1
	if err := json.NewDecoder(io.LimitReader(response.Body, maxAnswerBytes)).Decode(&config); err != nil {
		return standards.BenchConfigV1{}, fmt.Errorf("read the bench config: %w", err)
	}
	return config, nil
}
