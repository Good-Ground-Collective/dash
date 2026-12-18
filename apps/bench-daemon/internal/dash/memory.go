package dash

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
)

// MissionMemory is the recall set of one mission as Mission Control sent it.
// When NotModified is set the copy the caller already holds is current and
// Body is empty.
type MissionMemory struct {
	// Body is the `mission-memory` JSON exactly as received.
	Body json.RawMessage

	ETag        string
	NotModified bool
}

// FetchMissionMemory asks Dash for the recall set of the mission named by
// repository, kind and id, presenting the ETag of the copy already held; an
// empty etag asks unconditionally. It returns ErrKeyRejected when Dash refuses
// the key, and ErrUnreadableAnswer when the answer is not JSON or is longer
// than the limit.
func (c *Client) FetchMissionMemory(ctx context.Context, reporterName, key, repository, kind, id, etag string) (MissionMemory, error) {
	target := c.base.JoinPath("api/agents", reporterName, "missions", "memory")
	target.RawQuery = url.Values{"repository": {repository}, "kind": {kind}, "id": {id}}.Encode()

	request, err := http.NewRequestWithContext(ctx, http.MethodGet, target.String(), nil)
	if err != nil {
		return MissionMemory{}, fmt.Errorf("build request: %w", err)
	}
	request.Header.Set("Authorization", "Bearer "+key)
	request.Header.Set("Accept", "application/json")
	if etag != "" {
		request.Header.Set("If-None-Match", etag)
	}

	response, err := c.http.Do(request)
	if err != nil {
		return MissionMemory{}, fmt.Errorf("reach Dash: %w", err)
	}
	defer func() { _ = response.Body.Close() }()

	if response.StatusCode == http.StatusNotModified && etag != "" {
		return MissionMemory{ETag: etag, NotModified: true}, nil
	}
	if err := checkAnswered(response, target.Path); err != nil {
		return MissionMemory{}, err
	}

	body, err := io.ReadAll(io.LimitReader(response.Body, maxAnswerBytes+1))
	if err != nil {
		return MissionMemory{}, fmt.Errorf("read the mission memory: %w", err)
	}
	if len(body) > maxAnswerBytes || !json.Valid(body) {
		return MissionMemory{}, fmt.Errorf("read the mission memory: %w", ErrUnreadableAnswer)
	}
	return MissionMemory{Body: body, ETag: response.Header.Get("ETag")}, nil
}
