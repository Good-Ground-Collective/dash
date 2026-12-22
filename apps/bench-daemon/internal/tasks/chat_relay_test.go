package tasks_test

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

type receivedMessage struct {
	Type   string
	ID     string
	Text   string
	Images []struct {
		MediaType string
		Data      string
	}
}

// logged answers the lines a runner behaviour kept in the named file, once
// there are at least count of them.
func logged(t *testing.T, b *bench, name string, count int) []string {
	t.Helper()

	var lines []string
	waitFor(t, fmt.Sprintf("%d lines in %s", count, name), func() bool {
		content, err := os.ReadFile(filepath.Join(b.out, name))
		if err != nil {
			return false
		}
		lines = strings.Split(strings.TrimSpace(string(content)), "\n")
		return len(lines) >= count && lines[0] != ""
	})
	return lines
}

func receivedBy(t *testing.T, b *bench, taskID string, count int) []receivedMessage {
	t.Helper()

	var messages []receivedMessage
	for _, line := range logged(t, b, receivedPrefix+taskID+".jsonl", count) {
		var message receivedMessage
		if err := json.Unmarshal([]byte(line), &message); err != nil {
			t.Fatalf("decode the message line %.200s: %v", line, err)
		}
		messages = append(messages, message)
	}
	return messages
}

func storedTranscript(b *bench, chat string) []dash.TranscriptEntry {
	var entries []dash.TranscriptEntry
	for _, line := range b.server.ChatTranscript(chat) {
		entries = append(entries, line.TranscriptEntry)
	}
	return entries
}

func waitForTranscript(t *testing.T, b *bench, chat string, count int) {
	t.Helper()

	waitFor(t, fmt.Sprintf("%d transcript lines", count), func() bool { return len(b.server.ChatTranscript(chat)) >= count })
}

func startedChat(t *testing.T, b *bench, question string) string {
	t.Helper()

	chat := b.server.QueueChat(question)
	b.start()
	b.file("start-" + chat + ".json")
	return chat
}

func TestSupervisorWritesOwnerMessagesToTheRunnerAndRelaysItsTextWithIncreasingSeqs(t *testing.T) {
	b := newBench(t, "converse")
	chat := startedChat(t, b, "Hello?")

	first := b.server.SendChatMessage(chat, "hi there")
	second := b.server.SendChatMessage(chat, "and again")
	waitForTranscript(t, b, chat, 4)

	gotMessages := receivedBy(t, b, chat, 2)
	var got [][2]string
	for _, message := range gotMessages {
		got = append(got, [2]string{message.ID, message.Text})
	}
	if diff := cmp.Diff([][2]string{{first, "hi there"}, {second, "and again"}}, got); diff != "" {
		t.Errorf("messages the runner read (-want +got):\n%s", diff)
	}
	for _, message := range gotMessages {
		if message.Type != "message" || message.Images == nil {
			t.Errorf("message line = type %q images %v, want a message line with an images list, empty or not", message.Type, message.Images)
		}
	}
	wantTranscript := []dash.TranscriptEntry{
		{Seq: 1, Role: "agent", Text: "echo: hi there"},
		{Seq: 2, Role: "tool", Text: `{"file":"a"}`, ToolName: "Read"},
		{Seq: 3, Role: "agent", Text: "echo: and again"},
		{Seq: 4, Role: "tool", Text: `{"file":"a"}`, ToolName: "Read"},
	}
	if diff := cmp.Diff(wantTranscript, storedTranscript(b, chat)); diff != "" {
		t.Errorf("transcript (-want +got):\n%s", diff)
	}
	waitFor(t, "both messages to be acknowledged", func() bool { return len(b.server.AckedChatMessages(chat)) == 2 })
	if diff := cmp.Diff([]string{first, second}, b.server.AckedChatMessages(chat)); diff != "" {
		t.Errorf("acknowledged messages (-want +got):\n%s", diff)
	}
	waitFor(t, "the streamed text to reach Dash", func() bool { return len(b.server.ChatDeltas(chat)) > 0 })
	if got := strings.Join(b.server.ChatDeltas(chat), ""); !strings.HasPrefix(got, "echo") {
		t.Errorf("streamed text = %q, want the runner's deltas", got)
	}
}

func TestSupervisorWritesAnInterruptRequestToTheRunner(t *testing.T) {
	b := newBench(t, "converse")
	chat := startedChat(t, b, "Hello?")

	b.server.InterruptChat(chat)

	if got := logged(t, b, interruptPrefix+chat, 1); !strings.Contains(got[0], `"type":"interrupt"`) {
		t.Errorf("line the runner read = %q, want an interrupt line", got[0])
	}
}

func TestSupervisorAsksForMessagesAboutEveryTwoSecondsByDefault(t *testing.T) {
	b := newBench(t, "converse")
	b.supervisor.MessagePoll = 0
	startedChat(t, b, "Hello?")

	waitFor(t, "three reads of the messages", func() bool { return len(b.link.fetchTimes()) >= 3 })

	times := b.link.fetchTimes()
	for i := 1; i < 3; i++ {
		if gap := times[i].Sub(times[i-1]); gap < 1500*time.Millisecond || gap > 4*time.Second {
			t.Errorf("gap before read %d = %v, want about 2s", i+1, gap)
		}
	}
}

func TestSupervisorSendsMessageImagesBeyondOneMiBCappedAtFour(t *testing.T) {
	b := newBench(t, "converse")
	chat := startedChat(t, b, "Look at these.")
	big := bytes.Repeat([]byte("big"), 700<<10)
	images := [][]byte{big, []byte("one"), []byte("two"), []byte("three"), []byte("four"), []byte("five")}
	var ids []string
	for _, data := range images {
		ids = append(ids, b.server.UploadChatImage(chat, "image/png", data))
	}

	b.server.SendChatMessage(chat, "see?", ids...)

	got := receivedBy(t, b, chat, 1)[0]
	if len(got.Images) != 4 {
		t.Fatalf("images in the message line = %d, want 4", len(got.Images))
	}
	for i, image := range got.Images {
		decoded, err := base64.StdEncoding.DecodeString(image.Data)
		if err != nil || !bytes.Equal(decoded, images[i]) || image.MediaType != "image/png" {
			t.Errorf("image %d = type %q, %d bytes (%v), want image/png and the uploaded %d bytes", i, image.MediaType, len(decoded), err, len(images[i]))
		}
	}
}

func TestSupervisorLeavesOutAnImageDashDoesNotHaveAndStillDeliversTheMessage(t *testing.T) {
	b := newBench(t, "converse")
	chat := startedChat(t, b, "Look at these.")
	present := b.server.UploadChatImage(chat, "image/webp", []byte("present"))

	b.server.SendChatMessage(chat, "see?", strings.Repeat("0", 64), present)

	got := receivedBy(t, b, chat, 1)[0]
	if len(got.Images) != 1 || got.Images[0].MediaType != "image/webp" {
		t.Errorf("images = %+v, want only the image Dash has", got.Images)
	}
}

func TestSupervisorDeliversAMessagePendingWhenTheRunnerWentIdleToTheNextRunnerOnce(t *testing.T) {
	b := newBench(t, "idle-on-message-then-converse")
	chat := startedChat(t, b, "Hello?")

	message := b.server.SendChatMessage(chat, "anyone there?")
	waitForTranscript(t, b, chat, 2)

	if got := receivedBy(t, b, chat, 1); len(got) != 1 || got[0].ID != message {
		t.Errorf("messages the resumed runner read = %+v, want %s once", got, message)
	}
	if got := logged(t, b, "unacked-"+chat+".jsonl", 1); len(got) != 1 {
		t.Errorf("messages the first runner took without acknowledging = %d, want 1", len(got))
	}
	waitFor(t, "the message to be acknowledged", func() bool { return len(b.server.AckedChatMessages(chat)) == 1 })
	if got := b.link.acks(); got != 1 {
		t.Errorf("acknowledgements sent to Dash = %d, want 1, only after the resumed runner took the message", got)
	}
	if diff := cmp.Diff([]string{message}, b.server.AckedChatMessages(chat)); diff != "" {
		t.Errorf("acknowledged messages (-want +got):\n%s", diff)
	}
	if got := b.runner.started(); got != 2 {
		t.Errorf("runners started = %d, want 2", got)
	}
}

func TestSupervisorResumesAResumableChatWhenAMessageArrivesAndDeliversIt(t *testing.T) {
	b := newBench(t, "idle-then-converse")
	chat := b.server.QueueChat("Hello?")
	b.start()
	waitFor(t, "the chat to be reported resumable", func() bool { return b.server.IsResumable(chat) })

	message := b.server.SendChatMessage(chat, "you back?")
	waitForTranscript(t, b, chat, 2)

	if got := receivedBy(t, b, chat, 1); got[0].ID != message || got[0].Text != "you back?" {
		t.Errorf("message the resumed runner read = %+v, want %s", got[0], message)
	}
	var start struct{ ResumeSessionID string }
	if err := json.Unmarshal([]byte(b.file("start-"+chat+".json")), &start); err != nil || start.ResumeSessionID != "session-1" {
		t.Errorf("start line = resume %q (%v), want the session to resume", start.ResumeSessionID, err)
	}
	waitFor(t, "the message to be acknowledged", func() bool { return len(b.server.AckedChatMessages(chat)) == 1 })
}

func TestSupervisorNeverWritesAMessageTwiceWhenDashHasNotHeardItsAcknowledgement(t *testing.T) {
	b := newBench(t, "converse")
	b.link.chat.ackFailures = 3
	chat := startedChat(t, b, "Hello?")

	message := b.server.SendChatMessage(chat, "once only")
	waitFor(t, "the message to be acknowledged", func() bool { return len(b.server.AckedChatMessages(chat)) == 1 })
	waitForTranscript(t, b, chat, 2)
	time.Sleep(50 * time.Millisecond)

	if got := receivedBy(t, b, chat, 1); len(got) != 1 || got[0].ID != message {
		t.Errorf("messages the runner read = %+v, want %s once", got, message)
	}
	if got := b.link.acks(); got != 4 {
		t.Errorf("acknowledgements sent = %d, want 3 failures and then 1 that Dash took", got)
	}
}

func TestSupervisorSendsFinishedTextAgainUntilDashTakesItWithoutDuplicates(t *testing.T) {
	b := newBench(t, "converse")
	b.link.chat.transcriptFailures = 3
	chat := startedChat(t, b, "Hello?")

	b.server.SendChatMessage(chat, "try hard")
	waitForTranscript(t, b, chat, 2)

	want := []dash.TranscriptEntry{
		{Seq: 1, Role: "agent", Text: "echo: try hard"},
		{Seq: 2, Role: "tool", Text: `{"file":"a"}`, ToolName: "Read"},
	}
	if diff := cmp.Diff(want, storedTranscript(b, chat)); diff != "" {
		t.Errorf("transcript (-want +got):\n%s", diff)
	}
	if got := b.link.transcriptAttempts(); got < 4 {
		t.Errorf("transcript calls = %d, want at least 3 failures and a success", got)
	}
}

func TestSupervisorKeepsReadingTheRunnerWhileDashTakesNoDeltas(t *testing.T) {
	b := newBench(t, "flood")
	b.link.chat.holdDeltas = true
	chat := b.server.QueueChat("Flood me.")
	b.start()

	got := b.waitForResult().Payload

	if got.TaskID != chat || got.Outcome != standards.TaskResultV1PayloadOutcomeDone {
		t.Errorf("result = %q %q, want %s done though no delta was taken", got.TaskID, got.Outcome, chat)
	}
	if diff := cmp.Diff([]dash.TranscriptEntry{{Seq: 1, Role: "agent", Text: "the flooded answer"}}, storedTranscript(b, chat)); diff != "" {
		t.Errorf("transcript (-want +got), the finished text is never dropped:\n%s", diff)
	}
	if got := b.link.deltaAttempts(); got > 2 {
		t.Errorf("delta calls = %d for %d lines, want them held to the one in flight", got, floodDeltas)
	}
}

func TestSupervisorStoresTheLastLinesAndAcknowledgesTheMessagesBeforeItReportsTheChatResumable(t *testing.T) {
	b := newBench(t, "answer-then-idle")
	b.link.chat.transcriptFailures = 2
	b.link.chat.ackFailures = 2
	chat := startedChat(t, b, "Hello?")

	message := b.server.SendChatMessage(chat, "finish up")
	waitFor(t, "the chat to be reported resumable", func() bool { return b.server.IsResumable(chat) })

	want := []dash.TranscriptEntry{
		{Seq: 1, Role: "agent", Text: "echo: finish up"},
		{Seq: 2, Role: "tool", Text: `{"file":"a"}`, ToolName: "Read"},
	}
	if diff := cmp.Diff(want, storedTranscript(b, chat)); diff != "" {
		t.Errorf("transcript of the chat once resumable (-want +got):\n%s", diff)
	}
	if diff := cmp.Diff([]string{message}, b.server.AckedChatMessages(chat)); diff != "" {
		t.Errorf("acknowledged messages once resumable (-want +got):\n%s", diff)
	}
}

func TestSupervisorReleasesAResumableChatsFolderOnceDashStopsListingIt(t *testing.T) {
	b := newBench(t, "idle-exit")
	chat := b.server.QueueChat("Are you there?")
	b.start()
	waitFor(t, "the chat to be reported resumable", func() bool { return b.server.IsResumable(chat) })
	fetched := b.link.fetched()
	waitFor(t, "more reads of the offers", func() bool { return b.link.fetched() > fetched+3 })
	if b.workspaces.wasReleased(chat) {
		t.Fatalf("the folder of %s was released while Dash lists the chat as open", chat)
	}

	b.server.RequestTaskCancel(chat)

	waitFor(t, "the closed chat's folder to be released", func() bool { return b.workspaces.wasReleased(chat) })
}

func TestSupervisorKeepsAResumableChatsFolderWhenDashListsNoChats(t *testing.T) {
	b := newBench(t, "idle-exit")
	b.server.HideOpenChats(true)
	chat := b.server.QueueChat("Are you there?")
	b.start()
	waitFor(t, "the chat to be reported resumable", func() bool { return b.server.IsResumable(chat) })

	b.server.RequestTaskCancel(chat)
	fetched := b.link.fetched()
	waitFor(t, "more reads of the offers", func() bool { return b.link.fetched() > fetched+3 })

	if b.workspaces.wasReleased(chat) {
		t.Errorf("the folder of %s was released, want it kept for a Dash that lists no chats", chat)
	}
}
