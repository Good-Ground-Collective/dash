package tasks_test

import (
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
)

type writtenLine struct {
	Type    string
	ID      string
	SendNow bool
	Count   int
	AskID   int
}

func writtenTo(t *testing.T, b *bench, taskID string, count int) []writtenLine {
	t.Helper()

	var lines []writtenLine
	for _, raw := range logged(t, b, linesPrefix+taskID+".jsonl", count) {
		var written writtenLine
		if err := json.Unmarshal([]byte(raw), &written); err != nil {
			t.Fatalf("decode the line %.200s: %v", raw, err)
		}
		lines = append(lines, written)
	}
	return lines
}

func release(t *testing.T, b *bench, name string) {
	t.Helper()

	if err := os.WriteFile(filepath.Join(b.out, releasePrefix+name), nil, 0o600); err != nil {
		t.Fatal(err)
	}
}

func morePolls(t *testing.T, b *bench, count int) []dash.MessageTake {
	t.Helper()

	before := len(b.link.fetchTakes())
	waitFor(t, "more reads of the messages", func() bool { return len(b.link.fetchTakes()) >= before+count })
	return b.link.fetchTakes()[before:]
}

func TestSupervisorHoldsAnOrdinaryMessageUntilTheRunnerWantsItAtAStep(t *testing.T) {
	b := newBench(t, "at-a-step")
	chat := startedChat(t, b, "Hello?")

	ordinary := b.server.SendChatMessage(chat, "when you can")
	urgent := b.server.SendUrgentChatMessage(chat, "right now")

	if diff := cmp.Diff([]writtenLine{{Type: "message", ID: urgent, SendNow: true}}, writtenTo(t, b, chat, 1)); diff != "" {
		t.Errorf("lines before the step (-want +got):\n%s", diff)
	}
	if got := morePolls(t, b, 5); slices.Contains(got, dash.TakeAll) {
		t.Errorf("takes polled during a turn = %v, want only %q", got, dash.TakeUrgent)
	}
	if got := len(writtenTo(t, b, chat, 1)); got != 1 {
		t.Errorf("lines written before the step = %d, want 1", got)
	}

	release(t, b, stepPrefix+chat)

	want := []writtenLine{
		{Type: "message", ID: urgent, SendNow: true},
		{Type: "message", ID: ordinary},
		{Type: "messages.done", Count: 1, AskID: 1},
	}
	if diff := cmp.Diff(want, writtenTo(t, b, chat, 3)); diff != "" {
		t.Errorf("lines at the step (-want +got):\n%s", diff)
	}
	if got := morePolls(t, b, 3); slices.Contains(got[1:], dash.TakeAll) {
		t.Errorf("takes polled after the step = %v, want %q again", got, dash.TakeUrgent)
	}
	if diff := cmp.Diff([]string{urgent}, b.server.AckedChatMessages(chat)); diff != "" {
		t.Errorf("acknowledged before the runner's message.ack (-want +got):\n%s", diff)
	}

	release(t, b, ackPrefix+chat)

	waitFor(t, "the held message to be acknowledged", func() bool { return len(b.server.AckedChatMessages(chat)) == 2 })
	if diff := cmp.Diff([]string{urgent, ordinary}, b.server.AckedChatMessages(chat)); diff != "" {
		t.Errorf("acknowledged messages (-want +got):\n%s", diff)
	}
}

func TestSupervisorTellsTheRunnerItsAskIsDoneWhenTheReadFails(t *testing.T) {
	b := newBench(t, "at-a-step")
	chat := startedChat(t, b, "Hello?")
	urgent := b.server.SendUrgentChatMessage(chat, "right now")
	writtenTo(t, b, chat, 1)
	b.server.SendChatMessage(chat, "when you can")

	b.link.setFetchDown()
	release(t, b, stepPrefix+chat)

	want := []writtenLine{
		{Type: "message", ID: urgent, SendNow: true},
		{Type: "messages.done", Count: 0, AskID: 1},
	}
	if diff := cmp.Diff(want, writtenTo(t, b, chat, 2)); diff != "" {
		t.Errorf("lines when the read at the step fails (-want +got):\n%s", diff)
	}
}

func TestSupervisorAsksForEveryMessageWhileTheRunnerIsIdleUntilOneIsDelivered(t *testing.T) {
	b := newBench(t, "idle-between-turns")
	chat := startedChat(t, b, "Hello?")
	waitFor(t, "an idle read", func() bool { return slices.Contains(b.link.fetchTakes(), dash.TakeAll) })
	writtenTo(t, b, chat, 1)
	if got := morePolls(t, b, 4); slices.Contains(got, dash.TakeUrgent) {
		t.Errorf("takes polled while idle = %v, want only %q", got, dash.TakeAll)
	}

	message := b.server.SendChatMessage(chat, "when you can")

	want := []writtenLine{{Type: "messages.done"}, {Type: "message", ID: message}}
	if diff := cmp.Diff(want, writtenTo(t, b, chat, 2)); diff != "" {
		t.Errorf("lines written while idle (-want +got):\n%s", diff)
	}
	morePolls(t, b, 1)
	if got := morePolls(t, b, 4); slices.Contains(got, dash.TakeAll) {
		t.Errorf("takes polled after a delivery = %v, want only %q", got, dash.TakeUrgent)
	}
}

func TestSupervisorStopsAskingForEveryMessageOnceATurnStarts(t *testing.T) {
	b := newBench(t, "idle-then-working")
	chat := startedChat(t, b, "Hello?")
	waitFor(t, "an idle read", func() bool { return slices.Contains(b.link.fetchTakes(), dash.TakeAll) })
	if got := morePolls(t, b, 4); slices.Contains(got, dash.TakeUrgent) {
		t.Errorf("takes polled while idle = %v, want only %q", got, dash.TakeAll)
	}

	release(t, b, workPrefix+chat)
	waitForTranscript(t, b, chat, 1)
	morePolls(t, b, 1)

	if got := morePolls(t, b, 4); slices.Contains(got, dash.TakeAll) {
		t.Errorf("takes polled once a turn started = %v, want only %q", got, dash.TakeUrgent)
	}
}

func TestSupervisorStopsAskingForEveryMessageWhenTheRunnerStartsATurnBeforeAnyOutput(t *testing.T) {
	b := newBench(t, "idle-then-turn-start")
	chat := startedChat(t, b, "Hello?")
	waitFor(t, "an idle read", func() bool { return slices.Contains(b.link.fetchTakes(), dash.TakeAll) })
	if got := morePolls(t, b, 4); slices.Contains(got, dash.TakeUrgent) {
		t.Errorf("takes polled while idle = %v, want only %q", got, dash.TakeAll)
	}

	release(t, b, workPrefix+chat)
	waitFor(t, "an urgent read", func() bool {
		takes := b.link.fetchTakes()
		return takes[len(takes)-1] == dash.TakeUrgent
	})

	if got := morePolls(t, b, 4); slices.Contains(got, dash.TakeAll) {
		t.Errorf("takes polled once a turn started = %v, want only %q", got, dash.TakeUrgent)
	}
}

func TestSupervisorDeliversEveryMessageAtOnceFromADashThatIgnoresTake(t *testing.T) {
	b := newBench(t, "at-a-step")
	b.server.IgnoreMessageTake(true)
	chat := startedChat(t, b, "Hello?")

	message := b.server.SendChatMessage(chat, "when you can")

	if diff := cmp.Diff([]writtenLine{{Type: "message", ID: message}}, writtenTo(t, b, chat, 1)); diff != "" {
		t.Errorf("lines written (-want +got):\n%s", diff)
	}
	waitFor(t, "the message to be acknowledged", func() bool { return len(b.server.AckedChatMessages(chat)) == 1 })
	time.Sleep(20 * time.Millisecond)
	if got := len(writtenTo(t, b, chat, 1)); got != 1 {
		t.Errorf("lines written while Dash repeats the message = %d, want 1", got)
	}
}
