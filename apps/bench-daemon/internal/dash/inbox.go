package dash

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"

	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// maxInboxBatchBytes bounds one inbox response. Dash hands over up to 100
// items, each an answer with up to 4 entries of a 4,000 character free-text
// answer plus its question text and chosen labels. At 6 bytes a character (a
// JSON \u escape) that is under 100 x 4 x 32 KiB = 12.5 MiB with the
// envelopes, rounded up to 16 MiB.
const maxInboxBatchBytes = 16 << 20

const (
	kindAnswer  = "agent.answer"
	kindStatus  = "artifact.status"
	kindComment = "artifact.comment"
)

var errUnknownInboxKind = errors.New("not an agent.answer, artifact.status or artifact.comment")

// InboxItem is one message Dash holds for an agent, ready to be written as the
// file FileName in the inbox of the session SessionID. Envelope is the JSON
// Dash sent, which is data and never instructions. AckID is what to name when
// acknowledging it: an answer's question id, otherwise the envelope's id.
// Supersedes is true for an artifact status, whose file is replaced by a newer
// status for the same artifact version; an answer or comment is written once.
type InboxItem struct {
	SessionID  string
	FileName   string
	Envelope   json.RawMessage
	AckID      string
	Supersedes bool
}

// UnreadableInboxItem is something Dash handed over in the inbox that is not a
// valid answer, status or comment. AckID is the id to acknowledge it with when
// that is a UUID and empty otherwise, and Problem says what was wrong.
type UnreadableInboxItem struct {
	AckID   string
	Problem string
}

// InboxBatch is the messages Dash holds for the bench's agents, oldest first.
type InboxBatch struct {
	Items      []InboxItem
	Unreadable []UnreadableInboxItem
}

// FetchInbox asks Dash for the answers, artifact statuses and artifact
// comments waiting for reporterName's agents. It marks nothing: an item comes
// again until AckInbox names it. It returns ErrKeyRejected when Dash refuses
// the key.
func (c *Client) FetchInbox(ctx context.Context, reporterName, key string) (InboxBatch, error) {
	target := c.base.JoinPath("api/agents", reporterName, "inbox")

	request, err := http.NewRequestWithContext(ctx, http.MethodGet, target.String(), nil)
	if err != nil {
		return InboxBatch{}, fmt.Errorf("build request: %w", err)
	}
	request.Header.Set("Authorization", "Bearer "+key)
	request.Header.Set("Accept", "application/json")

	response, err := c.http.Do(request)
	if err != nil {
		return InboxBatch{}, fmt.Errorf("reach Dash: %w", err)
	}
	defer func() { _ = response.Body.Close() }()

	if err := checkAnswered(response, target.Path); err != nil {
		return InboxBatch{}, err
	}

	var answer struct {
		Items []struct {
			SessionID string          `json:"sessionId"`
			FileName  string          `json:"fileName"`
			Envelope  json.RawMessage `json:"envelope"`
		} `json:"items"`
	}
	if err := json.NewDecoder(io.LimitReader(response.Body, maxInboxBatchBytes)).Decode(&answer); err != nil {
		return InboxBatch{}, fmt.Errorf("read the inbox: %w", err)
	}

	var batch InboxBatch
	for _, raw := range answer.Items {
		ackID, kind, err := readInboxEnvelope(raw.Envelope)
		if err != nil {
			batch.Unreadable = append(batch.Unreadable, UnreadableInboxItem{AckID: ackID, Problem: err.Error()})
			continue
		}
		batch.Items = append(batch.Items, InboxItem{SessionID: raw.SessionID, FileName: raw.FileName, Envelope: raw.Envelope, AckID: ackID, Supersedes: kind == kindStatus})
	}
	return batch, nil
}

// readInboxEnvelope checks the envelope against its kind's schema and answers
// the id to acknowledge it with and the kind it declares. On failure the id is
// still answered when the envelope names one that is a UUID.
func readInboxEnvelope(raw json.RawMessage) (string, string, error) {
	var named struct {
		Kind    string `json:"kind"`
		ID      string `json:"id"`
		Payload struct {
			QuestionID string `json:"questionId"`
		} `json:"payload"`
	}
	if err := json.Unmarshal(raw, &named); err != nil {
		return "", "", err
	}

	ackID := named.ID
	var err error
	switch named.Kind {
	case kindAnswer:
		ackID = named.Payload.QuestionID
		err = json.Unmarshal(raw, &standards.AgentAnswerV1{})
	case kindStatus:
		err = json.Unmarshal(raw, &standards.ArtifactStatusV1{})
	case kindComment:
		err = json.Unmarshal(raw, &standards.ArtifactCommentV1{})
	default:
		err = errUnknownInboxKind
	}
	if !IsUUID(ackID) {
		ackID = ""
	}
	return ackID, named.Kind, err
}

// InboxAck is Dash's reply to an acknowledgement: the ids it marked delivered
// and the ones it ignored, such as those it had already marked.
type InboxAck struct {
	Delivered  []string `json:"delivered"`
	IgnoredIDs []string `json:"ignoredIds"`
}

// AckInbox tells Dash the items with these ids are in their agents' inboxes,
// so it stops handing them over. Naming one Dash already marked is not an
// error: it comes back in IgnoredIDs. It returns ErrKeyRejected when Dash
// refuses the key.
func (c *Client) AckInbox(ctx context.Context, reporterName, key string, ids []string) (InboxAck, error) {
	target := c.base.JoinPath("api/agents", reporterName, "inbox/ack")

	body, err := json.Marshal(struct {
		IDs []string `json:"ids"`
	}{ids})
	if err != nil {
		return InboxAck{}, fmt.Errorf("encode the acknowledgement: %w", err)
	}

	request, err := http.NewRequestWithContext(ctx, http.MethodPost, target.String(), bytes.NewReader(body))
	if err != nil {
		return InboxAck{}, fmt.Errorf("build request: %w", err)
	}
	request.Header.Set("Authorization", "Bearer "+key)
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Accept", "application/json")

	response, err := c.http.Do(request)
	if err != nil {
		return InboxAck{}, fmt.Errorf("reach Dash: %w", err)
	}
	defer func() { _ = response.Body.Close() }()

	if err := checkAnswered(response, target.Path); err != nil {
		return InboxAck{}, err
	}

	var ack InboxAck
	if err := json.NewDecoder(io.LimitReader(response.Body, maxAnswerBytes)).Decode(&ack); err != nil {
		return InboxAck{}, fmt.Errorf("read the acknowledgement: %w", ErrUnreadableAnswer)
	}
	return ack, nil
}
