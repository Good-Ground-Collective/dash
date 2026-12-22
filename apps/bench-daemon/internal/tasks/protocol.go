package tasks

import (
	"encoding/json"
	"fmt"
	"time"
)

const protocolVersion = 1

// startLine is the first line the daemon writes to a runner, in protocol version 1.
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

	// Kind is chat for a chat and absent for research. IdleTimeoutMs and
	// ResumeSessionID are for a chat only.
	Kind            string  `json:"kind,omitempty"`
	IdleTimeoutMs   *int64  `json:"idleTimeoutMs,omitempty"`
	ResumeSessionID *string `json:"resumeSessionId,omitempty"`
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
	Turns     *int     `json:"turns"`
	NumTurns  *int     `json:"numTurns"`
}

// turns is the turns the runner life took, whichever name the runner used for
// them, or 0.
func (l idleLine) turns() int {
	if l.Turns != nil {
		return *l.Turns
	}
	if l.NumTurns != nil {
		return *l.NumTurns
	}
	return 0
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
	case "session":
		return decodeAs[sessionLine](raw)
	case "permission.waiting":
		return decodeAs[permissionWaitingLine](raw)
	case "permission.settled":
		return decodeAs[permissionSettledLine](raw)
	case "artifact":
		return decodeAs[artifactLine](raw)
	case "idle":
		return decodeAs[idleLine](raw)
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
