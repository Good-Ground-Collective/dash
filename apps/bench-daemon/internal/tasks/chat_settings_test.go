package tasks_test

import (
	"encoding/json"
	"testing"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// noSettings stands for a line with no settings key.
const noSettings = ""

func settingTo(value string) dash.SettingChange {
	return dash.SettingChange{Named: true, Value: &value}
}

func lineKeys(t *testing.T, line string) map[string]json.RawMessage {
	t.Helper()

	var keys map[string]json.RawMessage
	if err := json.Unmarshal([]byte(line), &keys); err != nil {
		t.Fatalf("decode the line %.200s: %v", line, err)
	}
	return keys
}

// settingsReadBy is the settings of each of the first count message lines the
// chat's runners read, as written, or noSettings.
func settingsReadBy(t *testing.T, b *bench, chat string, count int) []string {
	t.Helper()

	var settings []string
	for _, line := range logged(t, b, receivedPrefix+chat+".jsonl", count) {
		settings = append(settings, string(lineKeys(t, line)["settings"]))
	}
	return settings
}

func TestSupervisorPutsTheAssignmentsModelAndEffortOnAChatsStartLine(t *testing.T) {
	for name, one := range map[string]struct {
		chosen dash.ChatSettings
		empty  bool
		want   map[string]string
	}{
		"both chosen":    {chosen: dash.ChatSettings{Model: settingTo("opus"), Effort: settingTo("high")}, want: map[string]string{"model": `"opus"`, "effort": `"high"`}},
		"model chosen":   {chosen: dash.ChatSettings{Model: settingTo("opus")}, want: map[string]string{"model": `"opus"`}},
		"effort chosen":  {chosen: dash.ChatSettings{Effort: settingTo("low")}, want: map[string]string{"effort": `"low"`}},
		"neither chosen": {want: map[string]string{}},
		"both empty":     {empty: true, want: map[string]string{}},
	} {
		t.Run(name, func(t *testing.T) {
			b := newBench(t, "converse")
			if one.empty {
				b.link.rework = func(payload *standards.TaskAssignedV1Payload) { payload.Model, payload.Effort = new(""), new("") }
			}
			chat := b.server.QueueChat("Hello?")
			b.server.ChooseChatSettings(chat, one.chosen)
			b.start()

			keys := lineKeys(t, b.file("start-"+chat+".json"))

			got := map[string]string{}
			for _, key := range []string{"model", "effort"} {
				if value, present := keys[key]; present {
					got[key] = string(value)
				}
			}
			if diff := cmp.Diff(one.want, got); diff != "" {
				t.Errorf("model and effort of the start line (-want +got):\n%s", diff)
			}
		})
	}
}

func TestSupervisorLeavesModelAndEffortOffAResearchTasksStartLine(t *testing.T) {
	b := newBench(t, "done")
	task := b.server.QueueTask("Why?")
	b.server.ChooseChatSettings(task, dash.ChatSettings{Model: settingTo("opus"), Effort: settingTo("high")})
	b.start()

	keys := lineKeys(t, b.file("start-"+task+".json"))

	for _, key := range []string{"model", "effort"} {
		if value, present := keys[key]; present {
			t.Errorf("start line of a research task has %s %s, want no such key", key, value)
		}
	}
}

func TestSupervisorWritesEachMessagesSettingsToTheRunner(t *testing.T) {
	b := newBench(t, "converse")
	chat := startedChat(t, b, "Hello?")

	b.server.SendChatSettingsMessage(chat, "a model", dash.ChatSettings{Model: settingTo("opus")})
	b.server.SendChatSettingsMessage(chat, "defaults", dash.ChatSettings{Model: dash.ToDefault(), Effort: dash.ToDefault()})
	b.server.SendChatSettingsMessage(chat, "an effort", dash.ChatSettings{Effort: settingTo("max")})
	b.server.SendChatMessage(chat, "nothing")

	want := []string{`{"model":"opus"}`, `{"model":null,"effort":null}`, `{"effort":"max"}`, noSettings}
	if diff := cmp.Diff(want, settingsReadBy(t, b, chat, len(want))); diff != "" {
		t.Errorf("settings of the message lines (-want +got):\n%s", diff)
	}
}

func TestSupervisorDeliversAnUnacknowledgedMessageToTheNextRunnerWithItsSettings(t *testing.T) {
	b := newBench(t, "idle-on-message-then-converse")
	chat := startedChat(t, b, "Hello?")

	b.server.SendChatSettingsMessage(chat, "think harder", dash.ChatSettings{Model: settingTo("opus"), Effort: settingTo("max")})

	want := []string{`{"model":"opus","effort":"max"}`}
	if diff := cmp.Diff(want, settingsReadBy(t, b, chat, 1)); diff != "" {
		t.Errorf("settings the next runner read (-want +got):\n%s", diff)
	}
	unacked := logged(t, b, "unacked-"+chat+".jsonl", 1)
	if got := string(lineKeys(t, unacked[0])["settings"]); got != want[0] {
		t.Errorf("settings the first runner read = %s, want %s", got, want[0])
	}
}

// resumedChat queues a chat whose first runner goes idle at once, starts the
// bench and waits until the chat is resumable. The next runner answers every
// message.
func resumedChat(t *testing.T, b *bench, chosen dash.ChatSettings) string {
	t.Helper()

	chat := b.server.QueueChat("Hello?")
	b.server.ChooseChatSettings(chat, chosen)
	b.start()
	waitFor(t, "the chat to be reported resumable", func() bool { return b.server.IsResumable(chat) })
	return chat
}

func TestSupervisorPutsAResumedChatBackOnTheDefaultModelWithItsFirstMessage(t *testing.T) {
	b := newBench(t, "idle-then-converse")
	chat := resumedChat(t, b, dash.ChatSettings{Model: settingTo("opus")})
	b.server.ChooseChatSettings(chat, dash.ChatSettings{Model: dash.ToDefault()})

	b.server.SendChatMessage(chat, "first")
	settingsReadBy(t, b, chat, 1)
	b.server.SendChatMessage(chat, "second")

	want := []string{`{"model":null}`, noSettings}
	if diff := cmp.Diff(want, settingsReadBy(t, b, chat, 2)); diff != "" {
		t.Errorf("settings of the resumed runner's message lines (-want +got):\n%s", diff)
	}
}

func TestSupervisorRestoresTheDefaultModelOnlyWhereAResumedChatNeedsIt(t *testing.T) {
	for name, one := range map[string]struct {
		chosen, sent dash.ChatSettings
		older        bool
		unassigned   bool
		want         string
	}{
		"effort named by the message":  {sent: dash.ChatSettings{Effort: settingTo("high")}, want: `{"model":null,"effort":"high"}`},
		"model named by the message":   {sent: dash.ChatSettings{Model: settingTo("sonnet")}, unassigned: true, want: `{"model":"sonnet"}`},
		"default named by the message": {sent: dash.ChatSettings{Model: dash.ToDefault()}, want: `{"model":null}`},
		"model on the assignment":      {chosen: dash.ChatSettings{Model: settingTo("opus")}, want: noSettings},
		"older Mission Control":        {older: true, want: noSettings},
	} {
		t.Run(name, func(t *testing.T) {
			b := newBench(t, "idle-then-converse")
			b.server.OmitChatSettings(one.older)
			if one.unassigned {
				b.link.rework = func(payload *standards.TaskAssignedV1Payload) { payload.Model = nil }
			}
			chat := resumedChat(t, b, one.chosen)

			b.server.SendChatSettingsMessage(chat, "back", one.sent)

			if diff := cmp.Diff([]string{one.want}, settingsReadBy(t, b, chat, 1)); diff != "" {
				t.Errorf("settings of the resumed runner's message line (-want +got):\n%s", diff)
			}
		})
	}
}

func TestSupervisorAddsNoSettingsToTheMessagesOfAChatThatWasNotResumed(t *testing.T) {
	b := newBench(t, "converse")
	chat := startedChat(t, b, "Hello?")

	b.server.SendChatMessage(chat, "first")

	if diff := cmp.Diff([]string{noSettings}, settingsReadBy(t, b, chat, 1)); diff != "" {
		t.Errorf("settings of the message line (-want +got):\n%s", diff)
	}
}
