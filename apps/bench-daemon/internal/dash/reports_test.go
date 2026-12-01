package dash_test

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

func clientFor(t *testing.T, handler http.HandlerFunc) *dash.Client {
	t.Helper()

	server := httptest.NewServer(handler)
	t.Cleanup(server.Close)
	client, err := dash.New(server.URL, nil)
	if err != nil {
		t.Fatalf("New(%s) failed: %v", server.URL, err)
	}
	return client
}

func metricsMessage() standards.BenchMetricsV1 {
	return standards.BenchMetricsV1{
		ID: "m-1", Kind: "bench.metrics", SchemaVersion: "1.0", EmittedAt: time.Now(),
		Payload: standards.BenchMetricsV1Payload{SampledAt: time.Now(), Disks: []standards.BenchMetricsV1PayloadDisksElem{}},
	}
}

func TestReportMetricsSendsTheMessageWithTheBenchKey(t *testing.T) {
	var path, authorization string
	client := clientFor(t, func(w http.ResponseWriter, r *http.Request) {
		path, authorization = r.URL.Path, r.Header.Get("Authorization")
		w.WriteHeader(http.StatusCreated)
		_, _ = w.Write([]byte(`{"outcome":"created"}`))
	})

	outcome, err := client.ReportMetrics(t.Context(), "bench-7", "secret", metricsMessage())
	if err != nil {
		t.Fatalf("ReportMetrics() failed: %v", err)
	}

	if outcome != dash.MetricsCreated {
		t.Errorf("ReportMetrics() outcome = %q, want created", outcome)
	}
	if path != "/api/benches/bench-7/metrics" || authorization != "Bearer secret" {
		t.Errorf("request was %s with authorization %q, want /api/benches/bench-7/metrics with the bench key", path, authorization)
	}
}

func TestReportMetricsReadsEachOutcome(t *testing.T) {
	for _, outcome := range []dash.MetricsOutcome{dash.MetricsDuplicate, dash.MetricsExpired} {
		client := clientFor(t, func(w http.ResponseWriter, _ *http.Request) {
			_, _ = w.Write([]byte(`{"outcome":"` + string(outcome) + `"}`))
		})

		got, err := client.ReportMetrics(t.Context(), "bench-7", "secret", metricsMessage())
		if err != nil || got != outcome {
			t.Errorf("ReportMetrics() answered %q = (%q, %v), want (%q, nil)", outcome, got, err, outcome)
		}
	}
}

func TestReportMetricsRejectsAnOutcomeItDoesNotKnow(t *testing.T) {
	client := clientFor(t, func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write([]byte(`{"outcome":"maybe"}`)) })

	if _, err := client.ReportMetrics(t.Context(), "bench-7", "secret", metricsMessage()); err == nil {
		t.Error("ReportMetrics() accepted an unknown outcome, want an error")
	}
}

func TestReportsSeparateARefusedKeyFromOtherFailures(t *testing.T) {
	tests := []struct {
		status    int
		wantKey   bool
		wantState int
	}{
		{http.StatusUnauthorized, true, 0},
		{http.StatusForbidden, true, 0},
		{http.StatusBadRequest, false, http.StatusBadRequest},
		{http.StatusServiceUnavailable, false, http.StatusServiceUnavailable},
	}
	for _, test := range tests {
		client := clientFor(t, func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(test.status) })

		err := client.ReportInfo(t.Context(), "bench-7", "secret", standards.BenchInfoV1{})

		var status *dash.StatusError
		switch {
		case test.wantKey && !errors.Is(err, dash.ErrKeyRejected):
			t.Errorf("ReportInfo() on %d = %v, want ErrKeyRejected", test.status, err)
		case !test.wantKey && (!errors.As(err, &status) || status.Status != test.wantState):
			t.Errorf("ReportInfo() on %d = %v, want a StatusError with that status", test.status, err)
		}
	}
}

func TestFetchBenchConfigIfChangedPresentsTheETag(t *testing.T) {
	var sent string
	client := clientFor(t, func(w http.ResponseWriter, r *http.Request) {
		sent = r.Header.Get("If-None-Match")
		w.WriteHeader(http.StatusNotModified)
	})

	answer, err := client.FetchBenchConfigIfChanged(t.Context(), "bench-7", "secret", "linux", `"v1"`)
	if err != nil {
		t.Fatalf("FetchBenchConfigIfChanged() failed: %v", err)
	}

	if !answer.NotModified || answer.ETag != `"v1"` || sent != `"v1"` {
		t.Errorf("answer = %+v after sending If-None-Match %q, want not modified under the same ETag", answer, sent)
	}
}

func TestFetchBenchConfigIfChangedReadsANewConfigAndItsETag(t *testing.T) {
	client := clientFor(t, func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("ETag", `"v2"`)
		_, _ = w.Write([]byte(`{"schemaVersion":"1.0","kind":"bench.config","id":"6f1c2a4e-8b3d-4c5e-9f70-1a2b3c4d5e6f","emittedAt":"2026-11-27T09:30:00Z","payload":{"watchList":["node"],"samplingIntervalSeconds":45}}`))
	})

	answer, err := client.FetchBenchConfigIfChanged(t.Context(), "bench-7", "secret", "linux", `"v1"`)
	if err != nil {
		t.Fatalf("FetchBenchConfigIfChanged() failed: %v", err)
	}

	if answer.NotModified || answer.ETag != `"v2"` || answer.Config.Payload.SamplingIntervalSeconds != 45 {
		t.Errorf("answer = %+v, want the new config under ETag v2", answer)
	}
}
