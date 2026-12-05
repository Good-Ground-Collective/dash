package dash_test

import (
	"fmt"
	"net/http"
	"strings"
	"testing"
)

func TestFetchAnswersDecodesABatchAboveOneMebibyte(t *testing.T) {
	const count = 100
	entry := fmt.Sprintf(`{"question":"Q?","selected":[],"other":%q}`, strings.Repeat("é", 4000))
	entries := strings.TrimSuffix(strings.Repeat(entry+",", 4), ",")
	one := fmt.Sprintf(`{"schemaVersion":"1.0","kind":"agent.answer","id":"9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d","emittedAt":"2026-12-04T10:00:00Z","payload":{"questionId":"9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d","sessionId":"s","outcome":"answered","answeredIn":"dash","answers":[%s]}}`, entries)
	body := `{"answers":[` + strings.TrimSuffix(strings.Repeat(one+",", count), ",") + `]}`
	if len(body) <= 1<<20 {
		t.Fatalf("test body is %d bytes, want above 1 MiB", len(body))
	}
	client := clientFor(t, func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(body))
	})

	batch, err := client.FetchAnswers(t.Context(), "bench-7", "secret")
	if err != nil {
		t.Fatalf("FetchAnswers() failed: %v", err)
	}
	if len(batch.Answers) != count {
		t.Errorf("FetchAnswers() read %d answers (%d unreadable), want %d", len(batch.Answers), len(batch.Unreadable), count)
	}
}
