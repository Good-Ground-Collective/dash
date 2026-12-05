package dash

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"regexp"

	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// maxAnswerBatchBytes bounds one answers response. Dash hands over up to 100
// answers (agentQuestionClaimLimit), each with up to 4 entries of a 4,000
// character free-text answer plus its question text and chosen labels. At 6
// bytes a character (a JSON \u escape) that is under 100 x 4 x 32 KiB = 12.5
// MiB with the envelopes, rounded up to 16 MiB.
const maxAnswerBatchBytes = 16 << 20

var uuidPattern = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$`)

// IsUUID is true for the ids Dash gives questions and their answers.
func IsUUID(id string) bool { return uuidPattern.MatchString(id) }

// UnreadableAnswer is something Dash handed over as an answer that is not a
// valid agent.answer. QuestionID is the question it names when that is a UUID
// and empty otherwise, and Problem says what was wrong.
type UnreadableAnswer struct {
	QuestionID string
	Problem    string
}

// AnswerBatch is the answers Dash holds for the bench's agents, oldest first.
type AnswerBatch struct {
	Answers    []standards.AgentAnswerV1
	Unreadable []UnreadableAnswer
}

// FetchAnswers asks Dash for the answers waiting for reporterName's agents. It
// marks nothing: an answer comes again until AckAnswers names it. It returns
// ErrKeyRejected when Dash refuses the key.
func (c *Client) FetchAnswers(ctx context.Context, reporterName, key string) (AnswerBatch, error) {
	target := c.base.JoinPath("api/agents", reporterName, "mailbox/answers")

	request, err := http.NewRequestWithContext(ctx, http.MethodGet, target.String(), nil)
	if err != nil {
		return AnswerBatch{}, fmt.Errorf("build request: %w", err)
	}
	request.Header.Set("Authorization", "Bearer "+key)
	request.Header.Set("Accept", "application/json")

	response, err := c.http.Do(request)
	if err != nil {
		return AnswerBatch{}, fmt.Errorf("reach Dash: %w", err)
	}
	defer func() { _ = response.Body.Close() }()

	if err := checkAnswered(response, target.Path); err != nil {
		return AnswerBatch{}, err
	}

	var answer struct {
		Answers []json.RawMessage `json:"answers"`
	}
	if err := json.NewDecoder(io.LimitReader(response.Body, maxAnswerBatchBytes)).Decode(&answer); err != nil {
		return AnswerBatch{}, fmt.Errorf("read the answers: %w", err)
	}
	return readAnswers(answer.Answers), nil
}

func readAnswers(messages []json.RawMessage) AnswerBatch {
	var batch AnswerBatch
	for _, raw := range messages {
		var message standards.AgentAnswerV1
		err := json.Unmarshal(raw, &message)
		if err == nil {
			batch.Answers = append(batch.Answers, message)
			continue
		}

		var named struct {
			Payload struct {
				QuestionID string `json:"questionId"`
			} `json:"payload"`
		}
		_ = json.Unmarshal(raw, &named)
		unreadable := UnreadableAnswer{Problem: err.Error()}
		if IsUUID(named.Payload.QuestionID) {
			unreadable.QuestionID = named.Payload.QuestionID
		}
		batch.Unreadable = append(batch.Unreadable, unreadable)
	}
	return batch
}

// AnswerAck is Dash's reply to an acknowledgement: the questions it marked and
// the ones it ignored, such as those it had already marked.
type AnswerAck struct {
	Delivered  []string `json:"delivered"`
	IgnoredIDs []string `json:"ignoredIds"`
}

// AckAnswers tells Dash the answers to these questions are in their agents'
// inboxes, so it stops handing them over. Naming one Dash already marked is
// not an error: it comes back in IgnoredIDs. It returns ErrKeyRejected when
// Dash refuses the key.
func (c *Client) AckAnswers(ctx context.Context, reporterName, key string, questionIDs []string) (AnswerAck, error) {
	target := c.base.JoinPath("api/agents", reporterName, "mailbox/answers/ack")

	body, err := json.Marshal(struct {
		QuestionIDs []string `json:"questionIds"`
	}{questionIDs})
	if err != nil {
		return AnswerAck{}, fmt.Errorf("encode the acknowledgement: %w", err)
	}

	request, err := http.NewRequestWithContext(ctx, http.MethodPost, target.String(), bytes.NewReader(body))
	if err != nil {
		return AnswerAck{}, fmt.Errorf("build request: %w", err)
	}
	request.Header.Set("Authorization", "Bearer "+key)
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Accept", "application/json")

	response, err := c.http.Do(request)
	if err != nil {
		return AnswerAck{}, fmt.Errorf("reach Dash: %w", err)
	}
	defer func() { _ = response.Body.Close() }()

	if err := checkAnswered(response, target.Path); err != nil {
		return AnswerAck{}, err
	}

	var ack AnswerAck
	if err := json.NewDecoder(io.LimitReader(response.Body, maxAnswerBytes)).Decode(&ack); err != nil {
		return AnswerAck{}, fmt.Errorf("read the acknowledgement: %w", ErrUnreadableAnswer)
	}
	return ack, nil
}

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
