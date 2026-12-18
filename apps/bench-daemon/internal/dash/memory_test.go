package dash_test

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
)

func memoryClient(t *testing.T, handler http.HandlerFunc) *dash.Client {
	t.Helper()

	server := httptest.NewServer(handler)
	t.Cleanup(server.Close)
	client, err := dash.New(server.URL, http.DefaultClient)
	if err != nil {
		t.Fatal(err)
	}
	return client
}

func TestFetchMissionMemorySendsTheScopeAndTheKey(t *testing.T) {
	client := memoryClient(t, func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet || r.URL.Path != "/api/agents/bench-7/missions/memory" || r.Header.Get("Authorization") != "Bearer the-key" {
			t.Errorf("request = %s %s auth %q, want GET /api/agents/bench-7/missions/memory with the key", r.Method, r.URL.Path, r.Header.Get("Authorization"))
		}
		query := r.URL.Query()
		if query.Get("repository") != "acme/tracker" || query.Get("kind") != "epic" || query.Get("id") != "978" {
			t.Errorf("query = %v, want acme/tracker epic 978", query)
		}
		w.Header().Set("ETag", `"v1"`)
		_, _ = w.Write([]byte(`{"notes":[]}`))
	})

	got, err := client.FetchMissionMemory(t.Context(), "bench-7", "the-key", "acme/tracker", "epic", "978", "")
	if err != nil {
		t.Fatalf("FetchMissionMemory() failed: %v", err)
	}
	if string(got.Body) != `{"notes":[]}` || got.ETag != `"v1"` || got.NotModified {
		t.Errorf("FetchMissionMemory() = %+v, want the body and the tag Dash sent", got)
	}
}

func TestFetchMissionMemorySendsIfNoneMatch(t *testing.T) {
	var sent string
	client := memoryClient(t, func(w http.ResponseWriter, r *http.Request) {
		sent = r.Header.Get("If-None-Match")
		w.WriteHeader(http.StatusNotModified)
	})

	if _, err := client.FetchMissionMemory(t.Context(), "bench-7", "k", "", "epic", "1", `"v1"`); err != nil {
		t.Fatalf("FetchMissionMemory() failed: %v", err)
	}
	if sent != `"v1"` {
		t.Errorf("If-None-Match = %q, want the tag held", sent)
	}
}

func TestFetchMissionMemoryReadsNotModified(t *testing.T) {
	client := memoryClient(t, func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusNotModified)
	})

	got, err := client.FetchMissionMemory(t.Context(), "bench-7", "k", "", "epic", "1", `"v1"`)
	if err != nil {
		t.Fatalf("FetchMissionMemory() failed: %v", err)
	}
	if !got.NotModified || got.ETag != `"v1"` || len(got.Body) != 0 {
		t.Errorf("FetchMissionMemory() = %+v, want not modified under the tag held", got)
	}
}

func TestFetchMissionMemoryRefusesWhatItCannotUse(t *testing.T) {
	cases := map[string]struct {
		status  int
		body    string
		wantErr error
	}{
		"key refused":        {status: http.StatusForbidden, wantErr: dash.ErrKeyRejected},
		"body is not JSON":   {status: http.StatusOK, body: "<html>", wantErr: dash.ErrUnreadableAnswer},
		"body is past limit": {status: http.StatusOK, body: `"` + strings.Repeat("a", 1<<20) + `"`, wantErr: dash.ErrUnreadableAnswer},
		"304 without a tag":  {status: http.StatusNotModified},
		"Dash down":          {status: http.StatusServiceUnavailable},
	}

	for name, tc := range cases {
		t.Run(name, func(t *testing.T) {
			client := memoryClient(t, func(w http.ResponseWriter, _ *http.Request) {
				w.WriteHeader(tc.status)
				_, _ = w.Write([]byte(tc.body))
			})

			_, err := client.FetchMissionMemory(t.Context(), "bench-7", "k", "", "epic", "1", "")
			if err == nil || (tc.wantErr != nil && !errors.Is(err, tc.wantErr)) {
				t.Errorf("FetchMissionMemory() error = %v, want %v", err, tc.wantErr)
			}
		})
	}
}
