package dash_test

import (
	"encoding/json"
	"testing"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
)

func TestChatSettingsTellAMissingSettingFromADefaultAndAValue(t *testing.T) {
	named := func(value string) dash.SettingChange { return dash.SettingChange{Named: true, Value: &value} }
	for name, one := range map[string]struct {
		text string
		want dash.ChatSettings
	}{
		"nothing named":          {`{}`, dash.ChatSettings{}},
		"model to default":       {`{"model":null}`, dash.ChatSettings{Model: dash.ToDefault()}},
		"effort to default":      {`{"effort":null}`, dash.ChatSettings{Effort: dash.ToDefault()}},
		"model to a value":       {`{"model":"opus"}`, dash.ChatSettings{Model: named("opus")}},
		"effort to a value":      {`{"effort":"high"}`, dash.ChatSettings{Effort: named("high")}},
		"value beside a default": {`{"model":"opus","effort":null}`, dash.ChatSettings{Model: named("opus"), Effort: dash.ToDefault()}},
	} {
		t.Run(name, func(t *testing.T) {
			var got dash.ChatSettings
			if err := json.Unmarshal([]byte(one.text), &got); err != nil {
				t.Fatalf("Unmarshal(%s) failed: %v", one.text, err)
			}
			if diff := cmp.Diff(one.want, got); diff != "" {
				t.Errorf("settings of %s (-want +got):\n%s", one.text, diff)
			}

			written, err := json.Marshal(got)
			if err != nil || string(written) != one.text {
				t.Errorf("Marshal(%+v) = %s (%v), want %s", got, written, err, one.text)
			}
		})
	}
}

func TestClientReadsTheSettingsOfAChatsMessages(t *testing.T) {
	held := holdChat(t)
	want := dash.ChatSettings{Model: dash.ToDefault()}
	held.server.SendChatSettingsMessage(held.chat, "one", want)
	held.server.SendChatMessage(held.chat, "two")

	got, err := held.client.FetchChatMessages(t.Context(), chatBench, chatKey, held.chat, held.claimID, dash.TakeAll)
	if err != nil {
		t.Fatalf("FetchChatMessages() failed: %v", err)
	}

	var settings []dash.ChatSettings
	for _, message := range got.Messages {
		settings = append(settings, message.Settings)
	}
	if diff := cmp.Diff([]dash.ChatSettings{want, {}}, settings); diff != "" {
		t.Errorf("settings of the messages (-want +got):\n%s", diff)
	}
}
