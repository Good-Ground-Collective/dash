package dash_test

import (
	"errors"
	"io"
	"net/http"
	"strings"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
)

type transportFunc func(*http.Request) (*http.Response, error)

func (f transportFunc) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func answering(status int, contentType, body string) transportFunc {
	return func(*http.Request) (*http.Response, error) {
		return &http.Response{
			StatusCode: status,
			Header:     http.Header{"Content-Type": {contentType}},
			Body:       io.NopCloser(strings.NewReader(body)),
		}, nil
	}
}

func TestIsLegacy(t *testing.T) {
	tests := []struct {
		apiURL string
		want   bool
	}{
		{"https://api.dash.doublel.studio", true},
		{"https://api.dash.doublel.studio/", true},
		{"https://api.dash.doublel.studio/mc", false},
		{"http://api.dash.doublel.studio", false},
		{"https://api.dash.doublel.studio:8443", false},
		{"https://dash.doublel.studio/mc", false},
		{"https://staging.api.dash.doublel.studio", false},
		{"http://127.0.0.1:3000", false},
		{"", false},
		{"://bad", false},
	}
	for _, tc := range tests {
		t.Run(tc.apiURL, func(t *testing.T) {
			if got := dash.IsLegacy(tc.apiURL); got != tc.want {
				t.Errorf("IsLegacy(%q) = %v, want %v", tc.apiURL, got, tc.want)
			}
		})
	}
}

func TestResolveBaseURL(t *testing.T) {
	const health = `{"status":"ok","checks":{"database":{"status":"ok"}}}`
	tests := []struct {
		name   string
		client transportFunc
		want   bool
	}{
		{"health json", answering(200, "application/json", health), true},
		{"web app 404 page", answering(404, "text/html", "<html><body>Not found</body></html>"), false},
		{"200 html", answering(200, "text/html", "<html></html>"), false},
		{"json without checks", answering(200, "application/json", `{"status":"ok"}`), false},
		{"json with null checks", answering(200, "application/json", `{"status":"ok","checks":null}`), false},
		{"json without status", answering(200, "application/json", `{"checks":{}}`), false},
		{"array", answering(200, "application/json", `[]`), false},
		{"server error", answering(503, "application/json", health), false},
		{"connection error", func(*http.Request) (*http.Response, error) { return nil, errors.New("dial tcp: refused") }, false},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got, moved := dash.ResolveBaseURL(t.Context(), &http.Client{Transport: tc.client}, dash.LegacyAPIURL+"/")

			if moved != tc.want {
				t.Fatalf("ResolveBaseURL() moved = %v, want %v", moved, tc.want)
			}
			want := dash.LegacyAPIURL + "/"
			if tc.want {
				want = dash.CurrentAPIURL
			}
			if got != want {
				t.Errorf("ResolveBaseURL() = %q, want %q", got, want)
			}
		})
	}
}

func TestResolveBaseURLProbesAnonymously(t *testing.T) {
	var seen []*http.Request
	client := &http.Client{Transport: transportFunc(func(r *http.Request) (*http.Response, error) {
		seen = append(seen, r)
		return answering(404, "text/html", "")(r)
	})}

	dash.ResolveBaseURL(t.Context(), client, dash.LegacyAPIURL)

	if len(seen) != 1 {
		t.Fatalf("probe requests = %d, want 1", len(seen))
	}
	if got := seen[0].URL.String(); got != "https://dash.doublel.studio/mc/healthz" {
		t.Errorf("probe URL = %q, want the new address's /healthz", got)
	}
	for _, header := range []string{"Authorization", "Cookie"} {
		if got := seen[0].Header.Get(header); got != "" {
			t.Errorf("probe sent %s = %q, want none", header, got)
		}
	}
}

func TestResolveBaseURLNeverProbesAnotherURL(t *testing.T) {
	for _, apiURL := range []string{"https://dash.example.com", "http://127.0.0.1:3000", dash.CurrentAPIURL, "https://api.dash.doublel.studio/x"} {
		t.Run(apiURL, func(t *testing.T) {
			client := &http.Client{Transport: transportFunc(func(r *http.Request) (*http.Response, error) {
				t.Errorf("request to %s, want no probe", r.URL)
				return nil, errors.New("unexpected")
			})}

			got, moved := dash.ResolveBaseURL(t.Context(), client, apiURL)

			if moved || got != apiURL {
				t.Errorf("ResolveBaseURL(%q) = %q, %v, want it unchanged", apiURL, got, moved)
			}
		})
	}
}
