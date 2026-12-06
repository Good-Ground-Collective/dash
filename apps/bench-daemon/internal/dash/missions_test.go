package dash_test

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

func TestReportMissionMapsDashsAnswers(t *testing.T) {
	cases := map[string]struct {
		status  int
		wantKey bool
		wantErr bool
	}{
		"stored":                {status: http.StatusOK},
		"key refused":           {status: http.StatusForbidden, wantKey: true},
		"key unknown":           {status: http.StatusUnauthorized, wantKey: true},
		"snapshot not readable": {status: http.StatusUnprocessableEntity, wantErr: true},
		"Dash down":             {status: http.StatusServiceUnavailable, wantErr: true},
	}

	for name, tc := range cases {
		t.Run(name, func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.Method != http.MethodPost || r.URL.Path != "/api/agents/bench-7/missions" || r.Header.Get("Authorization") != "Bearer the-key" {
					t.Errorf("request = %s %s auth %q, want POST /api/agents/bench-7/missions with the bench key", r.Method, r.URL.Path, r.Header.Get("Authorization"))
				}
				w.WriteHeader(tc.status)
				_, _ = w.Write([]byte(`{"outcome":"stored"}`))
			}))
			t.Cleanup(server.Close)
			client, err := dash.New(server.URL, nil)
			if err != nil {
				t.Fatal(err)
			}

			err = client.ReportMission(t.Context(), "bench-7", "the-key", standards.MissionStatusV1{})

			if got := errors.Is(err, dash.ErrKeyRejected); got != tc.wantKey {
				t.Errorf("ReportMission() key rejected = %t (%v), want %t", got, err, tc.wantKey)
			}
			if got := err != nil && !tc.wantKey; got != tc.wantErr {
				t.Errorf("ReportMission() failed = %t (%v), want %t", got, err, tc.wantErr)
			}
		})
	}
}
