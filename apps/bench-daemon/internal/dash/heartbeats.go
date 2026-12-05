package dash

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
)

// ErrUnreadableAnswer means Dash answered a batch of heartbeats or mailbox envelopes with something
// other than one known result per message, so none of them can be counted as stored.
var ErrUnreadableAnswer = errors.New("Dash's answer did not have one result per message")

// Outcomes Dash reports for a heartbeat. All three mean the sender can move past it.
const (
	OutcomeCreated   = "created"
	OutcomeDuplicate = "duplicate"
	OutcomeInvalid   = "invalid"
)

// HeartbeatIssue is one reason Dash refused a heartbeat.
type HeartbeatIssue struct {
	Path    string `json:"path"`
	Message string `json:"message"`
}

// HeartbeatResult is what Dash did with one heartbeat in a batch.
type HeartbeatResult struct {
	Outcome string           `json:"outcome"`
	Issues  []HeartbeatIssue `json:"issues"`
}

// SendHeartbeats sends a batch of agent heartbeats, as the JSON the hooks
// wrote, to Dash's batch route for reporterName. It answers one result per
// heartbeat, in order. It returns ErrKeyRejected when Dash refuses the key, and
// any other error when the batch was not taken and is worth sending again.
func (c *Client) SendHeartbeats(ctx context.Context, reporterName, key string, heartbeats []json.RawMessage) ([]HeartbeatResult, error) {
	target := c.base.JoinPath("api/agents", reporterName, "heartbeats/batch")

	body, err := json.Marshal(struct {
		Heartbeats []json.RawMessage `json:"heartbeats"`
	}{heartbeats})
	if err != nil {
		return nil, fmt.Errorf("encode heartbeats: %w", err)
	}

	request, err := http.NewRequestWithContext(ctx, http.MethodPost, target.String(), bytes.NewReader(body))
	if err != nil {
		return nil, fmt.Errorf("build request: %w", err)
	}
	request.Header.Set("Authorization", "Bearer "+key)
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Accept", "application/json")

	response, err := c.http.Do(request)
	if err != nil {
		return nil, fmt.Errorf("reach Dash: %w", err)
	}
	defer func() { _ = response.Body.Close() }()

	if response.StatusCode == http.StatusUnauthorized || response.StatusCode == http.StatusForbidden {
		return nil, ErrKeyRejected
	}
	if response.StatusCode != http.StatusOK {
		return nil, &StatusError{Path: target.Path, Status: response.StatusCode}
	}

	var answer struct {
		Results []HeartbeatResult `json:"results"`
	}
	if err := json.NewDecoder(io.LimitReader(response.Body, maxAnswerBytes)).Decode(&answer); err != nil {
		return nil, fmt.Errorf("read the heartbeat results: %w", ErrUnreadableAnswer)
	}
	if len(answer.Results) != len(heartbeats) {
		return nil, ErrUnreadableAnswer
	}
	for _, result := range answer.Results {
		if result.Outcome != OutcomeCreated && result.Outcome != OutcomeDuplicate && result.Outcome != OutcomeInvalid {
			return nil, ErrUnreadableAnswer
		}
	}
	return answer.Results, nil
}
