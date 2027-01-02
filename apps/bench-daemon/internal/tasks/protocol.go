package tasks

import (
	"encoding/json"
	"fmt"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
)

const protocolVersion = 1

// startLine is the first line the daemon writes to a runner, in protocol
// version 1, or 2 when it has a restriction.
type startLine struct {
	Type                string        `json:"type"`
	Protocol            int           `json:"protocol"`
	TaskID              string        `json:"taskId"`
	Question            string        `json:"question"`
	Earlier             []earlierTurn `json:"earlier"`
	CWD                 string        `json:"cwd"`
	Links               startLinks    `json:"links"`
	Repository          *string       `json:"repository,omitempty"`
	Deadline            time.Time     `json:"deadline"`
	TimeLimitMs         int64         `json:"timeLimitMs"`
	PermissionTimeoutMs int64         `json:"permissionTimeoutMs"`
	ClaudePath          string        `json:"claudePath"`

	// Kind is chat for a chat and absent for research. IdleTimeoutMs,
	// ResumeSessionID, Model and Effort are for a chat only.
	Kind            string  `json:"kind,omitempty"`
	IdleTimeoutMs   *int64  `json:"idleTimeoutMs,omitempty"`
	ResumeSessionID *string `json:"resumeSessionId,omitempty"`
	Model           string  `json:"model,omitempty"`
	Effort          string  `json:"effort,omitempty"`

	// Mission is absent for a task that is not a mission.
	Mission *startMission `json:"mission,omitempty"`

	// Agent is absent for a personal run.
	Agent *startAgent `json:"agent,omitempty"`

	// Restriction is for a personal run its starter did not pair the bench for.
	Restriction *startRestriction `json:"restriction,omitempty"`

	// Boxed is for a runner in a container.
	Boxed *startBoxed `json:"boxed,omitempty"`
}

// startMission is the mission the runner keeps going, by the scope and id
// `flight-rules mission` takes.
type startMission struct {
	Scope string `json:"scope"`
	ID    string `json:"id"`
}

// startAgent is the agent a run is for. It never carries a credential.
type startAgent struct {
	ID             string   `json:"id"`
	Name           string   `json:"name"`
	Persona        string   `json:"persona,omitempty"`
	EnablePlugins  []string `json:"enablePlugins"`
	DisablePlugins []string `json:"disablePlugins"`
}

type earlierTurn struct {
	Question string `json:"question"`
	Answer   string `json:"answer"`
}

type startLinks struct {
	Initiative *string `json:"initiative,omitempty"`
	Epic       *string `json:"epic,omitempty"`
	Ticket     *string `json:"ticket,omitempty"`
	Repository *string `json:"repository,omitempty"`
}

// cancelLine asks the runner to stop.
type cancelLine struct {
	Type   string `json:"type"`
	Reason string `json:"reason"`
}

type readyLine struct {
	Protocol      int    `json:"protocol"`
	RunnerVersion string `json:"runnerVersion"`
	SDKVersion    string `json:"sdkVersion"`
}

type sessionLine struct {
	SessionID    string        `json:"sessionId"`
	Model        string        `json:"model"`
	PluginErrors []pluginError `json:"pluginErrors"`
}

type pluginError struct {
	Plugin  string `json:"plugin"`
	Message string `json:"message"`
}

// rateLimitLine is what Claude said about the rate limit of the run's token.
type rateLimitLine struct {
	Status        string     `json:"status"`
	Utilization   *float64   `json:"utilization"`
	ResetsAt      *time.Time `json:"resetsAt"`
	RateLimitType string     `json:"rateLimitType"`
	ObservedAt    time.Time  `json:"observedAt"`
}

type permissionWaitingLine struct {
	QuestionID string    `json:"questionId"`
	ToolName   string    `json:"toolName"`
	ExpiresAt  time.Time `json:"expiresAt"`
}

type permissionSettledLine struct {
	QuestionID string `json:"questionId"`
	Decision   string `json:"decision"`
}

type artifactLine struct {
	ArtifactID string `json:"artifactId"`
	Version    int    `json:"version"`
	Verdict    string `json:"verdict"`
}

// idleLine says a chat's runner has waited out its idle timeout and is
// leaving. SessionID is the session to resume from, when the runner has one.
type idleLine struct {
	SessionID string   `json:"sessionId"`
	CostUSD   *float64 `json:"costUsd"`
	NumTurns  *int     `json:"numTurns"`
}

// turns is the turns the runner life took, or 0 when the line has none.
func (l idleLine) turns() int {
	if l.NumTurns != nil {
		return *l.NumTurns
	}
	return 0
}

// textDeltaLine is text the agent is writing, coalesced by the runner over
// about 150 ms.
type textDeltaLine struct {
	Text string `json:"text"`
}

// textLine is one finished assistant text block.
type textLine struct {
	Text string `json:"text"`
}

// toolLine is a tool the agent called. Input is JSON text the runner cut to at
// most 16 KiB, and Truncated says whether it did.
type toolLine struct {
	ToolName  string `json:"toolName"`
	Input     string `json:"input"`
	Truncated bool   `json:"truncated"`
}

// turnStartLine says a turn of a chat began that no message from this daemon
// announces, such as one the runner started to keep a mission going.
type turnStartLine struct{}

// turnEndLine says a turn of a chat ended, whichever way. The session stays
// open, and one turn may have answered several messages.
type turnEndLine struct {
	Outcome    string   `json:"outcome"`
	SessionID  string   `json:"sessionId"`
	Errors     []string `json:"errors"`
	CostUSD    *float64 `json:"costUsd"`
	NumTurns   *int     `json:"numTurns"`
	DurationMs int64    `json:"durationMs"`
}

// messageAckLine says the runner queued the message with the id for the agent.
// A message the runner did not queue, because its input was closed, gets none.
type messageAckLine struct {
	ID string `json:"id"`
}

// messageLine is one owner message for a chat's runner. Images are always
// present, though maybe empty, and at most maxMessageImages.
type messageLine struct {
	Type   string         `json:"type"`
	ID     string         `json:"id"`
	Text   string         `json:"text"`
	Images []messageImage `json:"images"`
	// SendNow asks the runner to have the agent read this at once.
	SendNow bool `json:"sendNow"`
	// Settings are the model and effort to change to before the message is
	// delivered, and absent when neither is named.
	Settings dash.ChatSettings `json:"settings,omitzero"`
}

// wantedIdle is the mode of a messagesWantedLine written between turns.
const wantedIdle = "idle"

// messagesWantedLine says a chat's session can take in the waiting messages:
// once, at a step boundary, or for as long as it is idle between turns.
type messagesWantedLine struct {
	Mode string `json:"mode"`
	// AskID tells apart the asks a runner holds a step for. It is zero for one
	// that holds none.
	AskID int `json:"askId"`
}

// messagesDoneLine answers one messagesWantedLine, after the message lines its
// read wrote, which Count numbers.
type messagesDoneLine struct {
	Type  string `json:"type"`
	Count int    `json:"count"`
	AskID int    `json:"askId,omitempty"`
}

// messageImage is an image an owner attached, its bytes base64 encoded.
type messageImage struct {
	MediaType string `json:"mediaType"`
	Data      string `json:"data"`
}

// interruptLine asks a chat's runner to stop the turn it is working on.
type interruptLine struct {
	Type string `json:"type"`
}

// controlLine tells a mission chat's runner to pause, resume or stop the
// mission, as its type says.
type controlLine struct {
	Type dash.MissionControl `json:"type"`
}

type resultLine struct {
	Outcome     string   `json:"outcome"`
	FailureCode string   `json:"failureCode"`
	SessionID   string   `json:"sessionId"`
	Answer      string   `json:"answer"`
	ArtifactID  string   `json:"artifactId"`
	Version     *int     `json:"version"`
	Errors      []string `json:"errors"`
	CostUSD     *float64 `json:"costUsd"`
	NumTurns    *int     `json:"numTurns"`
	DurationMs  int64    `json:"durationMs"`
}

// decodeLine reads one line the runner wrote to stdout. It answers the line as
// one of the line types above, or nil for a type this daemon does not know, so a
// newer runner never breaks an older daemon. A line of either kind is output.
func decodeLine(raw []byte) (any, error) {
	var head struct {
		Type string `json:"type"`
	}
	if err := json.Unmarshal(raw, &head); err != nil {
		return nil, fmt.Errorf("read a runner line: %w", err)
	}

	switch head.Type {
	case "ready":
		return decodeAs[readyLine](raw)
	case "restriction.applied":
		return decodeAs[restrictionAppliedLine](raw)
	case "session":
		return decodeAs[sessionLine](raw)
	case "session.options":
		return decodeAs[sessionOptionsLine](raw)
	case "rate_limit":
		return decodeAs[rateLimitLine](raw)
	case "permission.waiting":
		return decodeAs[permissionWaitingLine](raw)
	case "permission.settled":
		return decodeAs[permissionSettledLine](raw)
	case "artifact":
		return decodeAs[artifactLine](raw)
	case "idle":
		return decodeAs[idleLine](raw)
	case "text.delta":
		return decodeAs[textDeltaLine](raw)
	case "text":
		return decodeAs[textLine](raw)
	case "tool":
		return decodeAs[toolLine](raw)
	case "turn.start":
		return decodeAs[turnStartLine](raw)
	case "turn.end":
		return decodeAs[turnEndLine](raw)
	case "messages.wanted":
		return decodeAs[messagesWantedLine](raw)
	case "message.ack":
		return decodeAs[messageAckLine](raw)
	case "result":
		return decodeAs[resultLine](raw)
	default:
		return nil, nil
	}
}

func decodeAs[Line any](raw []byte) (any, error) {
	var line Line
	if err := json.Unmarshal(raw, &line); err != nil {
		return nil, fmt.Errorf("read a runner line: %w", err)
	}
	return line, nil
}
