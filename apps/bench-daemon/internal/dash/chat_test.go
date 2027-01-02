package dash_test

import (
	"bytes"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dashtest"
)

const (
	chatKey   = "bench-key"
	chatBench = "bench-1"
)

// heldChat is a chat the fake Dash gave to the bench, and the client calling it.
type heldChat struct {
	server  *dashtest.Server
	client  *dash.Client
	chat    string
	claimID string
}

func holdChat(t *testing.T) heldChat {
	t.Helper()

	server := dashtest.New(t, dashtest.Options{APIKey: chatKey, BenchID: chatBench})
	client, err := dash.New(server.URL, nil)
	if err != nil {
		t.Fatal(err)
	}
	chat := server.QueueChat("Hello?")
	assigned, err := client.ClaimTask(t.Context(), chatBench, chatKey, chat)
	if err != nil {
		t.Fatalf("ClaimTask(%s) failed: %v", chat, err)
	}
	return heldChat{server: server, client: client, chat: chat, claimID: assigned.Payload.ClaimID}
}

func TestClientFetchesAChatsMessagesAndAcknowledgesThem(t *testing.T) {
	held := holdChat(t)
	first := held.server.SendChatMessage(held.chat, "one", "abc")
	second := held.server.SendChatMessage(held.chat, "two")
	held.server.InterruptChat(held.chat)

	got, err := held.client.FetchChatMessages(t.Context(), chatBench, chatKey, held.chat, held.claimID, dash.TakeAll)
	if err != nil {
		t.Fatalf("FetchChatMessages() failed: %v", err)
	}

	var texts []string
	for _, message := range got.Messages {
		texts = append(texts, message.ID+" "+message.Text)
	}
	if diff := cmp.Diff([]string{first + " one", second + " two"}, texts); diff != "" {
		t.Errorf("messages (-want +got):\n%s", diff)
	}
	if !got.Interrupt || len(got.Messages[0].ImageIDs) != 1 || got.Messages[0].ImageIDs[0] != "abc" {
		t.Errorf("answer = interrupt %v image ids %v, want the interrupt and the first message's image", got.Interrupt, got.Messages[0].ImageIDs)
	}

	if err := held.client.AckChatMessages(t.Context(), chatBench, chatKey, held.chat, held.claimID, []string{first}); err != nil {
		t.Fatalf("AckChatMessages() failed: %v", err)
	}
	again, err := held.client.FetchChatMessages(t.Context(), chatBench, chatKey, held.chat, held.claimID, dash.TakeAll)
	if err != nil {
		t.Fatalf("FetchChatMessages() again failed: %v", err)
	}
	if len(again.Messages) != 1 || again.Messages[0].ID != second || again.Interrupt {
		t.Errorf("messages after the acknowledgement = %+v interrupt %v, want only %s and no second interrupt", again.Messages, again.Interrupt, second)
	}
}

func TestClientFetchesOnlyTheMessagesItsTakeNames(t *testing.T) {
	held := holdChat(t)
	ordinary := held.server.SendChatMessage(held.chat, "when you can")
	urgent := held.server.SendUrgentChatMessage(held.chat, "right now")

	tests := []struct {
		take dash.MessageTake
		want []string
	}{
		{take: dash.TakeUrgent, want: []string{urgent + " sendNow"}},
		{take: dash.TakeAll, want: []string{ordinary, urgent + " sendNow"}},
	}
	for _, test := range tests {
		t.Run(string(test.take), func(t *testing.T) {
			got, err := held.client.FetchChatMessages(t.Context(), chatBench, chatKey, held.chat, held.claimID, test.take)
			if err != nil {
				t.Fatalf("FetchChatMessages(%s) failed: %v", test.take, err)
			}

			var ids []string
			for _, message := range got.Messages {
				id := message.ID
				if message.SendNow {
					id += " sendNow"
				}
				ids = append(ids, id)
			}
			if diff := cmp.Diff(test.want, ids); diff != "" {
				t.Errorf("messages of take=%s (-want +got):\n%s", test.take, diff)
			}
		})
	}
}

func TestClientFetchesPendingMessagesOverOneMiB(t *testing.T) {
	held := holdChat(t)
	text := strings.Repeat("x", 64<<10)
	const count = 40
	for range count {
		held.server.SendChatMessage(held.chat, text)
	}

	got, err := held.client.FetchChatMessages(t.Context(), chatBench, chatKey, held.chat, held.claimID, dash.TakeAll)
	if err != nil {
		t.Fatalf("FetchChatMessages() failed: %v", err)
	}
	if len(got.Messages) != count {
		t.Errorf("FetchChatMessages() returned %d messages, want %d", len(got.Messages), count)
	}
}

func TestClientStoresTranscriptLinesOnceAndStreamsDeltas(t *testing.T) {
	held := holdChat(t)
	entries := []dash.TranscriptEntry{
		{Seq: 1, Role: "agent", Text: "hello"},
		{Seq: 2, Role: "tool", Text: `{"a":1}`, ToolName: "Read"},
	}

	for range 2 {
		if err := held.client.ReportTranscript(t.Context(), chatBench, chatKey, held.chat, held.claimID, entries); err != nil {
			t.Fatalf("ReportTranscript() failed: %v", err)
		}
	}
	if err := held.client.ReportDeltas(t.Context(), chatBench, chatKey, held.chat, held.claimID, "hel"); err != nil {
		t.Fatalf("ReportDeltas() failed: %v", err)
	}

	var stored []dash.TranscriptEntry
	for _, line := range held.server.ChatTranscript(held.chat) {
		stored = append(stored, line.TranscriptEntry)
	}
	if diff := cmp.Diff(entries, stored); diff != "" {
		t.Errorf("stored transcript (-want +got), sent twice:\n%s", diff)
	}
	if diff := cmp.Diff([]string{"hel"}, held.server.ChatDeltas(held.chat)); diff != "" {
		t.Errorf("deltas (-want +got):\n%s", diff)
	}
}

func TestClientDownloadsAnImageOverOneMiBWithItsMediaType(t *testing.T) {
	held := holdChat(t)
	data := bytes.Repeat([]byte("png"), 600<<10)
	id := held.server.UploadChatImage(held.chat, "image/png", data)

	got, err := held.client.FetchTaskImage(t.Context(), chatBench, chatKey, held.chat, held.claimID, id)

	if err != nil {
		t.Fatalf("FetchTaskImage() of %d bytes failed: %v", len(data), err)
	}
	if got.MediaType != "image/png" || !bytes.Equal(got.Data, data) {
		t.Errorf("image = type %q, %d bytes, want image/png and the %d uploaded bytes", got.MediaType, len(got.Data), len(data))
	}
}

func TestClientAnswersAnImageTheChatDoesNotHaveWithAStatusError(t *testing.T) {
	held := holdChat(t)

	_, err := held.client.FetchTaskImage(t.Context(), chatBench, chatKey, held.chat, held.claimID, "0000")

	var status *dash.StatusError
	if !errors.As(err, &status) || status.Status != http.StatusNotFound || !dash.RefusedAsInvalid(err) {
		t.Errorf("FetchTaskImage(unknown) = %v, want a 404 StatusError that is refused as invalid", err)
	}
}

func TestClientAnswersALostClaimOfEveryChatCallWithTheLeaseLostError(t *testing.T) {
	held := holdChat(t)
	calls := map[string]func() error{
		"FetchChatMessages": func() error {
			_, err := held.client.FetchChatMessages(t.Context(), chatBench, chatKey, held.chat, "stale", dash.TakeAll)
			return err
		},
		"AckChatMessages": func() error {
			return held.client.AckChatMessages(t.Context(), chatBench, chatKey, held.chat, "stale", []string{"m"})
		},
		"ReportTranscript": func() error {
			return held.client.ReportTranscript(t.Context(), chatBench, chatKey, held.chat, "stale", []dash.TranscriptEntry{{Seq: 1, Role: "agent", Text: "x"}})
		},
		"ReportDeltas": func() error {
			return held.client.ReportDeltas(t.Context(), chatBench, chatKey, held.chat, "stale", "x")
		},
		"FetchTaskImage": func() error {
			_, err := held.client.FetchTaskImage(t.Context(), chatBench, chatKey, held.chat, "stale", "abc")
			return err
		},
	}

	for name, call := range calls {
		t.Run(name, func(t *testing.T) {
			if err := call(); !errors.Is(err, dash.ErrTaskLeaseLost) {
				t.Errorf("%s with a stale claim = %v, want ErrTaskLeaseLost", name, err)
			}
		})
	}
}

func TestClientListsTheOpenChatsWithTheirStatesInTheOffers(t *testing.T) {
	held := holdChat(t)
	queued := held.server.QueueChat("Waiting.")

	offers, err := held.client.FetchTasks(t.Context(), chatBench, chatKey)
	if err != nil {
		t.Fatalf("FetchTasks() failed: %v", err)
	}

	want := []dash.OpenChat{{TaskID: held.chat, State: "running"}, {TaskID: queued, State: "queued"}}
	if diff := cmp.Diff(want, offers.Chats); diff != "" {
		t.Errorf("open chats (-want +got):\n%s", diff)
	}

	held.server.HideOpenChats(true)
	hidden, err := held.client.FetchTasks(t.Context(), chatBench, chatKey)
	if err != nil || hidden.Chats != nil {
		t.Errorf("FetchTasks() from a Dash that lists no chats = %v chats %v, want no list at all", err, hidden.Chats)
	}
}

func TestClientReportsAChatsSessionOptionsWithoutEscapingThemForHTML(t *testing.T) {
	var method, path, body string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		received, _ := io.ReadAll(r.Body)
		method, path, body = r.Method, r.URL.Path, string(received)
		w.WriteHeader(http.StatusNoContent)
	}))
	t.Cleanup(server.Close)
	client, err := dash.New(server.URL, nil)
	if err != nil {
		t.Fatal(err)
	}

	err = client.ReportSessionOptions(t.Context(), chatBench, chatKey, "task-1", "claim-1", dash.SessionOptions{
		Models:   []dash.SessionModel{{ID: "opus", Name: "Opus", EffortLevels: []string{}}},
		Commands: []dash.SessionCommand{{Name: "greet", Description: "a & b", ArgumentHint: "<name>", Aliases: []string{}}},
	})
	if err != nil {
		t.Fatalf("ReportSessionOptions() failed: %v", err)
	}

	if want := "PUT /api/benches/bench-1/tasks/task-1/session-options"; method+" "+path != want {
		t.Errorf("request = %s %s, want %s", method, path, want)
	}
	want := `{"claimId":"claim-1","models":[{"id":"opus","name":"Opus","effortLevels":[]}],` +
		`"commands":[{"name":"greet","description":"a & b","argumentHint":"<name>","aliases":[]}],"currentModel":null}` + "\n"
	if diff := cmp.Diff(want, body); diff != "" {
		t.Errorf("body (-want +got):\n%s", diff)
	}
}

func TestClientTellsApartTheRefusalsOfASessionOptionsReport(t *testing.T) {
	held := holdChat(t)
	options := dash.SessionOptions{Models: []dash.SessionModel{}, Commands: []dash.SessionCommand{}}
	report := func(claimID string, options dash.SessionOptions) error {
		return held.client.ReportSessionOptions(t.Context(), chatBench, chatKey, held.chat, claimID, options)
	}

	if err := report("another-claim", options); !errors.Is(err, dash.ErrTaskLeaseLost) {
		t.Errorf("ReportSessionOptions() under another claim = %v, want ErrTaskLeaseLost", err)
	}
	if err := report(held.claimID, dash.SessionOptions{}); !dash.RefusedAsInvalid(err) || dash.NotFound(err) {
		t.Errorf("ReportSessionOptions() with null lists = %v, want it refused as invalid", err)
	}
	held.server.LackSessionOptions(true)
	if err := report(held.claimID, options); !dash.NotFound(err) {
		t.Errorf("ReportSessionOptions() to a Dash without the route = %v, want not found", err)
	}
}
