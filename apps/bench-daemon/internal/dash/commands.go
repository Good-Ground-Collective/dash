package dash

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"

	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// ErrHarnessUpdatesNotGranted means Dash accepts the bench's key but the bench
// was not paired with permission to update harnesses, so Dash has no updates
// to give it.
var ErrHarnessUpdatesNotGranted = errors.New("this bench was not paired with permission to update harnesses")

// forbiddenCommandKeys are the payload keys a command line could arrive under.
// Dash never sends them, and a command that carries one is refused whole. They
// are the same names the standards package rejects in a bench.command.
var forbiddenCommandKeys = []string{"command", "commandLine", "args"}

// Command is a harness update Dash asked for. It holds the harness's id and
// nothing else: what updating that harness runs is the daemon's own decision.
type Command struct {
	CommandID string
	HarnessID string

	// CarriesCommandLine is set when the message held a command line, which a
	// bench.command never does. The daemon runs nothing for such a command.
	CarriesCommandLine bool
}

// CommandBatch is the updates Dash is holding for the bench.
type CommandBatch struct {
	Commands []Command

	// Unreadable counts messages that were not a valid bench.command and so
	// could not be answered.
	Unreadable int
}

// FetchCommands asks Dash for the harness updates it holds for the bench,
// oldest first. An update comes again until its result is reported. It returns
// ErrKeyRejected when Dash refuses the key and ErrHarnessUpdatesNotGranted when
// the bench was not paired for updates.
func (c *Client) FetchCommands(ctx context.Context, benchID, key string) (CommandBatch, error) {
	target := c.base.JoinPath("api/benches", benchID, "commands")

	request, err := http.NewRequestWithContext(ctx, http.MethodGet, target.String(), nil)
	if err != nil {
		return CommandBatch{}, fmt.Errorf("build request: %w", err)
	}
	request.Header.Set("Authorization", "Bearer "+key)
	request.Header.Set("Accept", "application/json")

	response, err := c.http.Do(request)
	if err != nil {
		return CommandBatch{}, fmt.Errorf("reach Dash: %w", err)
	}
	defer func() { _ = response.Body.Close() }()

	switch response.StatusCode {
	case http.StatusOK:
	case http.StatusUnauthorized:
		return CommandBatch{}, ErrKeyRejected
	case http.StatusForbidden:
		return CommandBatch{}, ErrHarnessUpdatesNotGranted
	default:
		return CommandBatch{}, &StatusError{Path: target.Path, Status: response.StatusCode}
	}

	var answer struct {
		Commands []json.RawMessage `json:"commands"`
	}
	if err := json.NewDecoder(io.LimitReader(response.Body, maxAnswerBytes)).Decode(&answer); err != nil {
		return CommandBatch{}, fmt.Errorf("read the commands: %w", err)
	}
	return readCommands(answer.Commands), nil
}

func readCommands(messages []json.RawMessage) CommandBatch {
	var batch CommandBatch
	for _, raw := range messages {
		var message standards.BenchCommandV1
		if err := json.Unmarshal(raw, &message); err != nil || message.Kind != "bench.command" {
			batch.Unreadable++
			continue
		}
		batch.Commands = append(batch.Commands, Command{
			CommandID:          message.Payload.CommandID,
			HarnessID:          message.Payload.HarnessID,
			CarriesCommandLine: carriesCommandLine(raw),
		})
	}
	return batch
}

func carriesCommandLine(message json.RawMessage) bool {
	var envelope struct {
		Payload map[string]json.RawMessage `json:"payload"`
	}
	if err := json.Unmarshal(message, &envelope); err != nil {
		return true
	}
	for _, key := range forbiddenCommandKeys {
		if _, present := envelope.Payload[key]; present {
			return true
		}
	}
	return false
}

// ReportCommandResult tells Dash how an update went. It returns ErrKeyRejected
// when Dash refuses the key, a *StatusError when Dash has no unfinished update
// by that id, and any other error when the message was not taken.
func (c *Client) ReportCommandResult(ctx context.Context, benchID, key string, message standards.BenchCommandResultV2) error {
	_, err := c.report(ctx, benchID, "commands/results", key, message)
	return err
}
