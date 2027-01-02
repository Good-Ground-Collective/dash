package dash

import (
	"context"
	"encoding/json"
	"fmt"
	"mime"
	"net/http"
	"net/url"
	"time"
)

// maxImageBytes is the most an image's answer may hold: Dash accepts images up
// to 5 MiB, and the answer is the image itself.
const maxImageBytes = 5 << 20

// maxMessagesBytes is the most a chat's messages answer may hold. Dash lists
// every message not yet acknowledged, each up to 65,536 characters, so a
// backlog may be larger than the limit of its other JSON answers.
const maxMessagesBytes = 32 << 20

// ChatMessage is one owner message Dash holds for a chat until the bench
// acknowledges it. Its images are named by their sha256, to be fetched with
// FetchTaskImage.
type ChatMessage struct {
	ID        string    `json:"id"`
	Seq       int       `json:"seq"`
	Text      string    `json:"text"`
	ImageIDs  []string  `json:"imageIds"`
	SendNow   bool      `json:"sendNow"`
	CreatedAt time.Time `json:"createdAt"`
	// Settings are the model and effort to change to from this message on.
	// Dash may name less of them on a later read than on an earlier one.
	Settings ChatSettings `json:"settings,omitzero"`
}

// ChatMessages is Dash's answer to a read of a chat's messages: the messages
// not yet acknowledged that the read's take names, in order, whether the owner
// asked the chat to stop what it is doing, and what they asked of its mission.
// Dash tells both once. Control is empty for nothing new.
type ChatMessages struct {
	Messages  []ChatMessage  `json:"messages"`
	Interrupt bool           `json:"interrupt"`
	Control   MissionControl `json:"control,omitempty"`
}

// MissionControl is what the owner asked of a mission chat.
type MissionControl string

const (
	// ControlPause holds the mission after its current step.
	ControlPause MissionControl = "pause"
	// ControlResume carries a paused mission on.
	ControlResume MissionControl = "resume"
	// ControlStop ends the mission with a handoff.
	ControlStop MissionControl = "stop"
)

// MessageTake says which waiting messages of a chat a read asks for. A Dash that
// predates it answers every one.
type MessageTake string

const (
	// TakeUrgent asks only for the messages the owner wants read at once.
	TakeUrgent MessageTake = "urgent"
	// TakeAll asks for every waiting message.
	TakeAll MessageTake = "all"
)

// TranscriptEntry is one finished line of a chat for its transcript. Seq is the
// bench's number for it within the claim, so sending it again changes nothing.
// Role is agent or tool, and a tool line names its tool.
type TranscriptEntry struct {
	Seq      int    `json:"seq"`
	Role     string `json:"role"`
	Text     string `json:"text"`
	ToolName string `json:"toolName,omitempty"`
}

// TaskImage is an image the owner attached to a message.
type TaskImage struct {
	MediaType string
	Data      []byte
}

// FetchChatMessages asks Dash for the messages of a chat the bench holds under
// claimID. It returns ErrTaskLeaseLost when the claim is not the bench's.
func (c *Client) FetchChatMessages(ctx context.Context, benchID, key, taskID, claimID string, take MessageTake) (ChatMessages, error) {
	route, err := taskRoute(taskID, "messages")
	if err != nil {
		return ChatMessages{}, fmt.Errorf("read the chat's messages: %w", err)
	}
	answer, err := c.taskExchange(ctx, exchangeRequest{
		method: http.MethodGet, benchID: benchID, route: route, key: key,
		query:     url.Values{"claimId": {claimID}, "take": {string(take)}},
		maxAnswer: maxMessagesBytes,
	})
	if err != nil {
		return ChatMessages{}, err
	}

	var messages ChatMessages
	if err := json.Unmarshal(answer.body, &messages); err != nil {
		return ChatMessages{}, fmt.Errorf("read the chat's messages: %w", err)
	}
	return messages, nil
}

// AckChatMessages tells Dash the bench handed the messages to the agent, so it
// stops telling them. It returns ErrTaskLeaseLost when the claim is not the
// bench's.
func (c *Client) AckChatMessages(ctx context.Context, benchID, key, taskID, claimID string, messageIDs []string) error {
	route, err := taskRoute(taskID, "messages/ack")
	if err != nil {
		return fmt.Errorf("acknowledge the chat's messages: %w", err)
	}
	body, err := json.Marshal(struct {
		ClaimID    string   `json:"claimId"`
		MessageIDs []string `json:"messageIds"`
	}{ClaimID: claimID, MessageIDs: messageIDs})
	if err != nil {
		return fmt.Errorf("encode the message acknowledgement: %w", err)
	}
	_, err = c.taskCall(ctx, http.MethodPost, benchID, route, key, body)
	return err
}

// ReportTranscript stores finished lines of a chat. A line whose seq Dash
// already holds from the claim is ignored, so sending a batch again is safe. It
// returns ErrTaskLeaseLost when the claim is not the bench's.
func (c *Client) ReportTranscript(ctx context.Context, benchID, key, taskID, claimID string, entries []TranscriptEntry) error {
	route, err := taskRoute(taskID, "transcript")
	if err != nil {
		return fmt.Errorf("report the chat's transcript: %w", err)
	}
	body, err := json.Marshal(struct {
		ClaimID string            `json:"claimId"`
		Entries []TranscriptEntry `json:"entries"`
	}{ClaimID: claimID, Entries: entries})
	if err != nil {
		return fmt.Errorf("encode the chat's transcript: %w", err)
	}
	_, err = c.taskCall(ctx, http.MethodPost, benchID, route, key, body)
	return err
}

// ReportDeltas tells Dash the text the agent wrote since the last delta. Dash
// shows it to the owner and stores nothing. It returns ErrTaskLeaseLost when
// the claim is not the bench's.
func (c *Client) ReportDeltas(ctx context.Context, benchID, key, taskID, claimID, text string) error {
	route, err := taskRoute(taskID, "deltas")
	if err != nil {
		return fmt.Errorf("report the chat's text: %w", err)
	}
	body, err := json.Marshal(struct {
		ClaimID string `json:"claimId"`
		Text    string `json:"text"`
	}{ClaimID: claimID, Text: text})
	if err != nil {
		return fmt.Errorf("encode the chat's text: %w", err)
	}
	_, err = c.taskCall(ctx, http.MethodPost, benchID, route, key, body)
	return err
}

// FetchTaskImage downloads an image the owner attached to a message of a chat
// the bench holds under claimID, by its sha256. Its answer is read up to 5 MiB,
// not the limit of Dash's JSON answers. It returns ErrTaskLeaseLost when the
// claim is not the bench's, and a StatusError with status 404 for an image the
// chat does not have.
func (c *Client) FetchTaskImage(ctx context.Context, benchID, key, taskID, claimID, sha256 string) (TaskImage, error) {
	route, err := taskRoute(taskID, "images/"+url.PathEscape(sha256))
	if err != nil {
		return TaskImage{}, fmt.Errorf("download the image: %w", err)
	}
	answer, err := c.taskExchange(ctx, exchangeRequest{
		method: http.MethodGet, benchID: benchID, route: route, key: key,
		query:  url.Values{"claimId": {claimID}},
		accept: "image/*", maxAnswer: maxImageBytes,
	})
	if err != nil {
		return TaskImage{}, err
	}

	mediaType, _, err := mime.ParseMediaType(answer.contentType)
	if err != nil {
		return TaskImage{}, fmt.Errorf("read the image's type %q: %w", answer.contentType, err)
	}
	return TaskImage{MediaType: mediaType, Data: answer.body}, nil
}
