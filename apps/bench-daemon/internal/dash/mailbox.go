package dash

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
)

// MailboxResult is what Dash did with one envelope in a batch. Reason, which
// is `malformed`, `unknown-kind`, `not-yet-supported` or `id-in-use`, and
// Issues are set only when Outcome is OutcomeInvalid.
type MailboxResult struct {
	Outcome string           `json:"outcome"`
	Reason  string           `json:"reason"`
	Issues  []HeartbeatIssue `json:"issues"`
}

// SendMailbox sends a batch of mailbox envelopes, as the JSON the agents
// wrote, to Dash's mailbox route for reporterName. It answers one result per
// envelope, in order. It returns ErrKeyRejected when Dash refuses the key, and
// any other error when the batch was not taken and is worth sending again.
func (c *Client) SendMailbox(ctx context.Context, reporterName, key string, messages []json.RawMessage) ([]MailboxResult, error) {
	target := c.base.JoinPath("api/agents", reporterName, "mailbox")

	body, err := json.Marshal(struct {
		Messages []json.RawMessage `json:"messages"`
	}{messages})
	if err != nil {
		return nil, fmt.Errorf("encode mailbox envelopes: %w", err)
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
	if response.StatusCode == http.StatusConflict {
		return nil, missingContent(target.Path, response.Body)
	}
	if response.StatusCode != http.StatusOK {
		return nil, &StatusError{Path: target.Path, Status: response.StatusCode}
	}

	var answer struct {
		Results []MailboxResult `json:"results"`
	}
	if err := json.NewDecoder(io.LimitReader(response.Body, maxAnswerBytes)).Decode(&answer); err != nil {
		return nil, fmt.Errorf("read the mailbox results: %w", ErrUnreadableAnswer)
	}
	if len(answer.Results) != len(messages) {
		return nil, ErrUnreadableAnswer
	}
	for _, result := range answer.Results {
		if result.Outcome != OutcomeCreated && result.Outcome != OutcomeDuplicate && result.Outcome != OutcomeInvalid {
			return nil, ErrUnreadableAnswer
		}
	}
	return answer.Results, nil
}

// missingContent reads the artifact ids a 409 names as missing. A body that
// cannot be read names none.
func missingContent(path string, body io.Reader) error {
	var conflict struct {
		ArtifactIDs []string `json:"artifactIds"`
	}
	_ = json.NewDecoder(io.LimitReader(body, maxAnswerBytes)).Decode(&conflict)
	return &MissingContentError{
		StatusError: StatusError{Path: path, Status: http.StatusConflict},
		ArtifactIDs: conflict.ArtifactIDs,
	}
}
