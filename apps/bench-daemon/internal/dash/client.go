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

	// Code is the refusal code Dash named, when it named one.
	Code string
}

// Error names the path and status Dash answered with.
func (e *StatusError) Error() string {
	if e.Code != "" {
		return fmt.Sprintf("Dash answered %s with status %d (%s)", e.Path, e.Status, e.Code)
	}
	return fmt.Sprintf("Dash answered %s with status %d", e.Path, e.Status)
}

// MissingContentError is Dash's 409 for a mailbox batch. ArtifactIDs are the
// artifacts it named as missing, when it named any.
type MissingContentError struct {
	StatusError
	ArtifactIDs []string
}

// Unwrap answers the status, so ContentMissing and RefusedAsInvalid see it.
func (e *MissingContentError) Unwrap() error {
	return &e.StatusError
}

// MissingArtifacts answers the artifact ids a 409 named as missing, or none
// for any other error.
func MissingArtifacts(err error) []string {
	var missing *MissingContentError
	if errors.As(err, &missing) {
		return missing.ArtifactIDs
	}
	return nil
}

// TooLarge is true when Dash answered that the request body is over its size
// limit, so a smaller request may be taken where this one was not.
func TooLarge(err error) bool {
	var status *StatusError
	return errors.As(err, &status) && status.Status == http.StatusRequestEntityTooLarge
}

// NotFound is true when Dash answered 404, as it does for a route it does not
// have.
func NotFound(err error) bool {
	var status *StatusError
	return errors.As(err, &status) && status.Status == http.StatusNotFound
}

// ContentMissing is true when Dash answered a mailbox batch with a 409: an
// envelope names content it does not hold, which is no fault of the batch, so
// the sender keeps its files and sends them again after uploading.
func ContentMissing(err error) bool {
	var status *StatusError
	return errors.As(err, &status) && status.Status == http.StatusConflict
}

// RefusedAsInvalid is true when Dash answered that the request itself is wrong,
// as opposed to being busy, down, or refusing the key.
func RefusedAsInvalid(err error) bool {
	var status *StatusError
	if !errors.As(err, &status) {
		return false
	}
	switch status.Status {
	case http.StatusRequestTimeout, http.StatusTooEarly, http.StatusTooManyRequests:
		return false
	default:
		return status.Status >= 400 && status.Status < 500
	}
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

// ConfigAnswer is Dash's answer to a config request. When NotModified is set
// the config the sender already holds is current and Config is empty.
type ConfigAnswer struct {
	Config      standards.BenchConfigV1
	ETag        string
	NotModified bool
}

// FetchBenchConfig asks Dash what the bench should watch, authenticating with
// key. goos is the bench's operating system, `darwin` or `linux`. It returns
// ErrKeyRejected when Dash refuses the key.
func (c *Client) FetchBenchConfig(ctx context.Context, benchID, key, goos string) (standards.BenchConfigV1, error) {
	answer, err := c.FetchBenchConfigIfChanged(ctx, benchID, key, goos, "")
	return answer.Config, err
}

// FetchBenchConfigIfChanged asks for the bench's config like FetchBenchConfig,
// presenting the ETag of the config the bench already holds. Dash answers
// NotModified when that config is still current. An empty etag asks for the
// config unconditionally.
func (c *Client) FetchBenchConfigIfChanged(ctx context.Context, benchID, key, goos, etag string) (ConfigAnswer, error) {
	target := c.base.JoinPath("api/benches", benchID, "config")
	target.RawQuery = url.Values{"os": {goos}}.Encode()

	request, err := http.NewRequestWithContext(ctx, http.MethodGet, target.String(), nil)
	if err != nil {
		return ConfigAnswer{}, fmt.Errorf("build request: %w", err)
	}
	request.Header.Set("Authorization", "Bearer "+key)
	request.Header.Set("Accept", "application/json")
	if etag != "" {
		request.Header.Set("If-None-Match", etag)
	}

	response, err := c.http.Do(request)
	if err != nil {
		return ConfigAnswer{}, fmt.Errorf("reach Dash: %w", err)
	}
	defer func() { _ = response.Body.Close() }()

	if response.StatusCode == http.StatusUnauthorized || response.StatusCode == http.StatusForbidden {
		return ConfigAnswer{}, ErrKeyRejected
	}
	if response.StatusCode == http.StatusNotModified && etag != "" {
		return ConfigAnswer{ETag: etag, NotModified: true}, nil
	}
	if response.StatusCode != http.StatusOK {
		return ConfigAnswer{}, &StatusError{Path: target.Path, Status: response.StatusCode}
	}

	var config standards.BenchConfigV1
	if err := json.NewDecoder(io.LimitReader(response.Body, maxAnswerBytes)).Decode(&config); err != nil {
		return ConfigAnswer{}, fmt.Errorf("read the bench config: %w", err)
	}
	return ConfigAnswer{Config: config, ETag: response.Header.Get("ETag")}, nil
}
