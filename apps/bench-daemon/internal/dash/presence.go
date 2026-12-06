package dash

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"regexp"
)

var uuidPattern = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$`)

// IsUUID is true for the ids Dash gives questions, answers, statuses and comments.
func IsUUID(id string) bool { return uuidPattern.MatchString(id) }

// Presence is the owner's "I'm away" flag as Dash holds it. When NotModified
// is set the reading the sender already holds is current and the rest is empty.
type Presence struct {
	Away bool

	// UpdatedAt is when the owner last changed the flag, as Dash wrote it, or
	// nil if never.
	UpdatedAt *string

	ETag        string
	NotModified bool
}

// FetchPresence asks Dash whether the owner is away, presenting the ETag of
// the reading already held; an empty etag asks unconditionally. It returns
// ErrKeyRejected when Dash refuses the key.
func (c *Client) FetchPresence(ctx context.Context, reporterName, key, etag string) (Presence, error) {
	target := c.base.JoinPath("api/agents", reporterName, "presence")

	request, err := http.NewRequestWithContext(ctx, http.MethodGet, target.String(), nil)
	if err != nil {
		return Presence{}, fmt.Errorf("build request: %w", err)
	}
	request.Header.Set("Authorization", "Bearer "+key)
	request.Header.Set("Accept", "application/json")
	if etag != "" {
		request.Header.Set("If-None-Match", etag)
	}

	response, err := c.http.Do(request)
	if err != nil {
		return Presence{}, fmt.Errorf("reach Dash: %w", err)
	}
	defer func() { _ = response.Body.Close() }()

	if response.StatusCode == http.StatusNotModified && etag != "" {
		return Presence{ETag: etag, NotModified: true}, nil
	}
	if err := checkAnswered(response, target.Path); err != nil {
		return Presence{}, err
	}

	var reading struct {
		Away      *bool   `json:"away"`
		UpdatedAt *string `json:"updatedAt"`
	}
	if err := json.NewDecoder(io.LimitReader(response.Body, maxAnswerBytes)).Decode(&reading); err != nil || reading.Away == nil {
		return Presence{}, fmt.Errorf("read the presence: %w", ErrUnreadableAnswer)
	}
	return Presence{Away: *reading.Away, UpdatedAt: reading.UpdatedAt, ETag: response.Header.Get("ETag")}, nil
}

func checkAnswered(response *http.Response, path string) error {
	switch response.StatusCode {
	case http.StatusOK:
		return nil
	case http.StatusUnauthorized, http.StatusForbidden:
		return ErrKeyRejected
	default:
		return &StatusError{Path: path, Status: response.StatusCode}
	}
}
