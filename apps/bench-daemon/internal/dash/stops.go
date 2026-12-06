package dash

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"

	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// maxStopBatchBytes bounds one stops response: up to 100 small agent.stop
// envelopes, each with a reason of a few thousand characters at most.
const maxStopBatchBytes = 4 << 20

// FetchStops asks Dash for the stop requests waiting for reporterName's
// sessions, oldest first. It marks nothing: a stop comes again until AckStops
// names it. It returns ErrKeyRejected when Dash refuses the key, and an error
// when the answer is not a list of valid agent.stop envelopes.
func (c *Client) FetchStops(ctx context.Context, reporterName, key string) ([]standards.AgentStopV1, error) {
	target := c.base.JoinPath("api/agents", reporterName, "mailbox/stops")

	request, err := http.NewRequestWithContext(ctx, http.MethodGet, target.String(), nil)
	if err != nil {
		return nil, fmt.Errorf("build request: %w", err)
	}
	request.Header.Set("Authorization", "Bearer "+key)
	request.Header.Set("Accept", "application/json")

	response, err := c.http.Do(request)
	if err != nil {
		return nil, fmt.Errorf("reach Dash: %w", err)
	}
	defer func() { _ = response.Body.Close() }()

	if err := checkAnswered(response, target.Path); err != nil {
		return nil, err
	}

	var batch struct {
		Stops []standards.AgentStopV1 `json:"stops"`
	}
	if err := json.NewDecoder(io.LimitReader(response.Body, maxStopBatchBytes)).Decode(&batch); err != nil {
		return nil, fmt.Errorf("read the stops: %w", ErrUnreadableAnswer)
	}
	return batch.Stops, nil
}

// StopAck is Dash's reply to an acknowledgement: the stops it marked delivered
// and the ones it ignored, such as those it had already marked.
type StopAck struct {
	Delivered  []string `json:"delivered"`
	IgnoredIDs []string `json:"ignoredIds"`
}

// AckStops tells Dash the stops with these envelope ids are in their sessions'
// inboxes, so it stops handing them over. Naming one Dash already marked is
// not an error: it comes back in IgnoredIDs. It returns ErrKeyRejected when
// Dash refuses the key.
func (c *Client) AckStops(ctx context.Context, reporterName, key string, stopIDs []string) (StopAck, error) {
	target := c.base.JoinPath("api/agents", reporterName, "mailbox/stops/ack")

	body, err := json.Marshal(struct {
		StopIDs []string `json:"stopIds"`
	}{stopIDs})
	if err != nil {
		return StopAck{}, fmt.Errorf("encode the acknowledgement: %w", err)
	}

	request, err := http.NewRequestWithContext(ctx, http.MethodPost, target.String(), bytes.NewReader(body))
	if err != nil {
		return StopAck{}, fmt.Errorf("build request: %w", err)
	}
	request.Header.Set("Authorization", "Bearer "+key)
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Accept", "application/json")

	response, err := c.http.Do(request)
	if err != nil {
		return StopAck{}, fmt.Errorf("reach Dash: %w", err)
	}
	defer func() { _ = response.Body.Close() }()

	if err := checkAnswered(response, target.Path); err != nil {
		return StopAck{}, err
	}

	var ack StopAck
	if err := json.NewDecoder(io.LimitReader(response.Body, maxAnswerBytes)).Decode(&ack); err != nil {
		return StopAck{}, fmt.Errorf("read the acknowledgement: %w", ErrUnreadableAnswer)
	}
	return ack, nil
}
