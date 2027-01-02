package tasks

import (
	"encoding/json"
	"io"
	"testing"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
)

// fillableRunner is a runner whose queue is full while full is set. It keeps
// the settings of the message lines it takes, as written.
type fillableRunner struct {
	runnerProcess
	t        *testing.T
	full     bool
	settings []string
}

func (r *fillableRunner) send(line any) error {
	r.t.Helper()

	if r.full {
		return errOutboxFull
	}
	written, err := json.Marshal(line)
	if err != nil {
		r.t.Fatal(err)
	}
	var keys map[string]json.RawMessage
	if err := json.Unmarshal(written, &keys); err != nil {
		r.t.Fatal(err)
	}
	r.settings = append(r.settings, string(keys["settings"]))
	return nil
}

func pumpFor(runner runnerProcess, restoreModel bool) *messagePump {
	return newChatRelay(&Supervisor{Out: io.Discard}, "task-1", "claim-1", runner, restoreModel).messages
}

func TestMessagePumpSendsAStalledMessageWithTheSettingsOfTheLatestRead(t *testing.T) {
	runner := &fillableRunner{t: t, full: true}
	pump := pumpFor(runner, false)
	pump.deliver(t.Context(), dash.ChatMessage{ID: "message-1", Settings: dash.ChatSettings{Model: dash.ToDefault()}})

	runner.full = false
	pump.deliver(t.Context(), dash.ChatMessage{ID: "message-1"})

	if diff := cmp.Diff([]string{""}, runner.settings); diff != "" {
		t.Errorf("settings written (-want +got):\n%s", diff)
	}
}

func TestMessagePumpRestoresTheDefaultModelOnTheFirstLineTheRunnerTakes(t *testing.T) {
	runner := &fillableRunner{t: t, full: true}
	pump := pumpFor(runner, true)
	pump.deliver(t.Context(), dash.ChatMessage{ID: "message-1"})

	runner.full = false
	pump.deliver(t.Context(), dash.ChatMessage{ID: "message-1"})
	pump.deliver(t.Context(), dash.ChatMessage{ID: "message-2"})

	if diff := cmp.Diff([]string{`{"model":null}`, ""}, runner.settings); diff != "" {
		t.Errorf("settings written (-want +got):\n%s", diff)
	}
}

func TestKnowsChatSettingsFromTaskAssigned17(t *testing.T) {
	for version, want := range map[string]bool{"1.0": false, "1.6": false, "1.7": true, "1.10": true} {
		if got := knowsChatSettings(version); got != want {
			t.Errorf("knowsChatSettings(%q) = %t, want %t", version, got, want)
		}
	}
}
