package dash_test

import (
	"fmt"
	"io"
	"net/http"
	"strings"
	"testing"

	"github.com/google/go-cmp/cmp"
)

const (
	answerQuestion = "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d"
	statusID       = "0b6f2a3e-5c1d-4e8a-9f27-3d4c5b6a7e81"
	commentID      = "1c7a3b4f-6d2e-4f9b-8a38-4e5d6c7b8f92"
	artifactID     = "2d8b4c5a-7e3f-4a0c-9b49-5f6e7d8c9a03"
)

func answerEnvelope(entries string) string {
	return fmt.Sprintf(`{"schemaVersion":"1.0","kind":"agent.answer","id":"3e9c5d6b-8f40-4b1d-8c5a-607f8e9dab14","emittedAt":"2026-12-04T10:00:00Z","payload":{"questionId":%q,"sessionId":"s","outcome":"answered","answeredIn":"dash","answers":[%s]}}`, answerQuestion, entries)
}

func statusEnvelope() string {
	return fmt.Sprintf(`{"schemaVersion":"1.0","kind":"artifact.status","id":%q,"emittedAt":"2026-12-04T10:00:00Z","payload":{"artifactId":%q,"artifactVersion":1,"sessionId":"s","state":"rejected","problems":[{"code":"overflow","message":"Too wide.","width":"compact"}]}}`, statusID, artifactID)
}

func commentEnvelope() string {
	return fmt.Sprintf(`{"schemaVersion":"1.0","kind":"artifact.comment","id":%q,"emittedAt":"2026-12-04T10:00:00Z","payload":{"artifactId":%q,"artifactVersion":1,"sessionId":"s","author":{"displayName":"Seth"},"body":"Looks good."}}`, commentID, artifactID)
}

func item(session, name, envelope string) string {
	return fmt.Sprintf(`{"sessionId":%q,"fileName":%q,"envelope":%s}`, session, name, envelope)
}

func TestFetchInboxDecodesABatchAboveOneMebibyte(t *testing.T) {
	const count = 100
	entry := fmt.Sprintf(`{"question":"Q?","selected":[],"other":%q}`, strings.Repeat("é", 4000))
	entries := strings.TrimSuffix(strings.Repeat(entry+",", 4), ",")
	one := item("s", answerQuestion+".answer.json", answerEnvelope(entries))
	body := `{"items":[` + strings.TrimSuffix(strings.Repeat(one+",", count), ",") + `]}`
	if len(body) <= 1<<20 {
		t.Fatalf("test body is %d bytes, want above 1 MiB", len(body))
	}
	client := clientFor(t, func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(body))
	})

	batch, err := client.FetchInbox(t.Context(), "bench-7", "secret")
	if err != nil {
		t.Fatalf("FetchInbox() failed: %v", err)
	}
	if len(batch.Items) != count {
		t.Errorf("FetchInbox() read %d items (%d unreadable), want %d", len(batch.Items), len(batch.Unreadable), count)
	}
}

func TestFetchInboxNamesWhatToAcknowledgeForEachKind(t *testing.T) {
	body := `{"items":[` + strings.Join([]string{
		item("s", answerQuestion+".answer.json", answerEnvelope("")),
		item("s", artifactID+".v1.status.json", statusEnvelope()),
		item("s", commentID+".comment.json", commentEnvelope()),
	}, ",") + `]}`
	var path, auth string
	client := clientFor(t, func(w http.ResponseWriter, r *http.Request) {
		path, auth = r.URL.Path, r.Header.Get("Authorization")
		_, _ = w.Write([]byte(body))
	})

	batch, err := client.FetchInbox(t.Context(), "bench-7", "secret")
	if err != nil {
		t.Fatalf("FetchInbox() failed: %v", err)
	}

	var ackIDs, files []string
	for _, got := range batch.Items {
		ackIDs = append(ackIDs, got.AckID)
		files = append(files, got.SessionID+"/"+got.FileName)
	}
	if diff := cmp.Diff([]string{answerQuestion, statusID, commentID}, ackIDs); diff != "" {
		t.Errorf("acknowledgement ids (-want +got):\n%s", diff)
	}
	wantFiles := []string{"s/" + answerQuestion + ".answer.json", "s/" + artifactID + ".v1.status.json", "s/" + commentID + ".comment.json"}
	if diff := cmp.Diff(wantFiles, files); diff != "" {
		t.Errorf("files (-want +got):\n%s", diff)
	}
	if path != "/api/agents/bench-7/inbox" || auth != "Bearer secret" {
		t.Errorf("asked %s with %q, want the bench-7 inbox under the key", path, auth)
	}
}

func TestFetchInboxSetsAsideAnItemThatIsNotAValidEnvelope(t *testing.T) {
	brokenStatus := strings.Replace(statusEnvelope(), `"state":"rejected"`, `"state":"maybe"`, 1)
	body := `{"items":[` + strings.Join([]string{
		item("s", artifactID+".v1.status.json", brokenStatus),
		item("s", "x.answer.json", `{"kind":"agent.question","id":"`+statusID+`"}`),
		item("s", "y.comment.json", `"text"`),
	}, ",") + `]}`
	client := clientFor(t, func(w http.ResponseWriter, r *http.Request) { _, _ = w.Write([]byte(body)) })

	batch, err := client.FetchInbox(t.Context(), "bench-7", "secret")
	if err != nil {
		t.Fatalf("FetchInbox() failed: %v", err)
	}

	if len(batch.Items) != 0 {
		t.Errorf("FetchInbox() read %d items, want none readable", len(batch.Items))
	}
	var ackIDs []string
	for _, unreadable := range batch.Unreadable {
		ackIDs = append(ackIDs, unreadable.AckID)
	}
	if diff := cmp.Diff([]string{statusID, statusID, ""}, ackIDs); diff != "" {
		t.Errorf("unreadable acknowledgement ids (-want +got):\n%s", diff)
	}
}

func TestAckInboxPostsTheIDsAndReadsTheReply(t *testing.T) {
	var path, body string
	client := clientFor(t, func(w http.ResponseWriter, r *http.Request) {
		raw, _ := io.ReadAll(r.Body)
		path, body = r.URL.Path, string(raw)
		_, _ = w.Write([]byte(`{"delivered":["a"],"ignoredIds":["b"]}`))
	})

	ack, err := client.AckInbox(t.Context(), "bench-7", "secret", []string{"a", "b"})
	if err != nil {
		t.Fatalf("AckInbox() failed: %v", err)
	}

	if path != "/api/agents/bench-7/inbox/ack" || body != `{"ids":["a","b"]}` {
		t.Errorf("AckInbox() sent %s %s, want the ids posted to the ack route", path, body)
	}
	if diff := cmp.Diff([]string{"a"}, ack.Delivered); diff != "" {
		t.Errorf("delivered (-want +got):\n%s", diff)
	}
	if diff := cmp.Diff([]string{"b"}, ack.IgnoredIDs); diff != "" {
		t.Errorf("ignored (-want +got):\n%s", diff)
	}
}
