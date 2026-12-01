package pairing_test

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dashtest"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/pairing"
)

type recordedWaits struct {
	waits []time.Duration
}

func (r *recordedWaits) wait(_ context.Context, d time.Duration) error {
	r.waits = append(r.waits, d)
	return nil
}

func newClient(t *testing.T, baseURL string, waits *recordedWaits) *pairing.Client {
	t.Helper()
	client, err := pairing.New(pairing.Options{BaseURL: baseURL, Wait: waits.wait})
	if err != nil {
		t.Fatalf("pairing.New(%q) failed: %v", baseURL, err)
	}
	return client
}

func TestRequestCodeReturnsTheCodeToShow(t *testing.T) {
	server := dashtest.New(t, dashtest.Options{})
	client := newClient(t, server.URL, &recordedWaits{})

	code, err := client.RequestCode(t.Context())
	if err != nil {
		t.Fatalf("RequestCode() failed: %v", err)
	}

	if got, want := code.DisplayCode(), "KXQF-7HPM"; got != want {
		t.Errorf("DisplayCode() = %q, want %q", got, want)
	}
	if got, want := code.VerificationURI, server.URL+"/pair"; got != want {
		t.Errorf("VerificationURI = %q, want %q", got, want)
	}
}

func TestCollectKeyPollsUntilApproved(t *testing.T) {
	tests := []struct {
		name      string
		answers   []dashtest.Answer
		wantWaits []time.Duration
	}{
		{
			name:      "approved on the first poll",
			answers:   []dashtest.Answer{dashtest.Approved()},
			wantWaits: []time.Duration{5 * time.Second},
		},
		{
			name:      "pending twice then approved",
			answers:   []dashtest.Answer{dashtest.Pending(), dashtest.Pending(), dashtest.Approved()},
			wantWaits: []time.Duration{5 * time.Second, 5 * time.Second, 5 * time.Second},
		},
		{
			name:      "slow down adds five seconds from then on",
			answers:   []dashtest.Answer{dashtest.SlowDown(), dashtest.Pending(), dashtest.Approved()},
			wantWaits: []time.Duration{5 * time.Second, 10 * time.Second, 10 * time.Second},
		},
		{
			name:      "a bare 429 slows polling like slow down",
			answers:   []dashtest.Answer{dashtest.TooManyRequests(""), dashtest.Pending(), dashtest.Approved()},
			wantWaits: []time.Duration{5 * time.Second, 10 * time.Second, 10 * time.Second},
		},
		{
			name:      "a 429 with Retry-After waits that long once",
			answers:   []dashtest.Answer{dashtest.TooManyRequests("30"), dashtest.Pending(), dashtest.Approved()},
			wantWaits: []time.Duration{5 * time.Second, 30 * time.Second, 5 * time.Second},
		},
		{
			name:      "a Retry-After shorter than the interval does not speed polling up",
			answers:   []dashtest.Answer{dashtest.TooManyRequests("1"), dashtest.Approved()},
			wantWaits: []time.Duration{5 * time.Second, 5 * time.Second},
		},
		{
			name:      "a Retry-After beyond a minute is cut to a minute",
			answers:   []dashtest.Answer{dashtest.TooManyRequests("3600"), dashtest.Approved()},
			wantWaits: []time.Duration{5 * time.Second, 60 * time.Second},
		},
		{
			name: "a 429 that also names slow down keeps slowing polling",
			answers: []dashtest.Answer{
				{Status: http.StatusTooManyRequests, Body: `{"error":"slow_down"}`},
				dashtest.Approved(),
			},
			wantWaits: []time.Duration{5 * time.Second, 10 * time.Second},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			server := dashtest.New(t, dashtest.Options{PollAnswers: tt.answers, APIKey: "bench-key-1", BenchID: "bench-7", Rotated: true})
			waits := &recordedWaits{}
			client := newClient(t, server.URL, waits)
			code, err := client.RequestCode(t.Context())
			if err != nil {
				t.Fatalf("RequestCode() failed: %v", err)
			}

			paired, err := client.CollectKey(t.Context(), code)
			if err != nil {
				t.Fatalf("CollectKey() failed: %v", err)
			}

			want := pairing.Paired{APIKey: "bench-key-1", BenchID: "bench-7", Scopes: []string{"benches:report"}, Rotated: true}
			if diff := cmp.Diff(want, paired); diff != "" {
				t.Errorf("CollectKey() mismatch (-want +got):\n%s", diff)
			}
			if diff := cmp.Diff(tt.wantWaits, waits.waits); diff != "" {
				t.Errorf("waits between polls mismatch (-want +got):\n%s", diff)
			}
		})
	}
}

func TestCollectKeyStopsWhenDashSaysTheCodeIsNoUse(t *testing.T) {
	tests := []struct {
		name   string
		answer dashtest.Answer
		want   error
	}{
		{"denied", dashtest.Denied(), pairing.ErrDenied},
		{"expired", dashtest.Expired(), pairing.ErrExpired},
		{
			"unknown code",
			dashtest.Answer{Status: http.StatusBadRequest, Body: `{"error":"invalid_grant","error_description":"gone"}`},
			pairing.ErrInvalidGrant,
		},
		{
			"an error the flow does not define",
			dashtest.Answer{Status: http.StatusBadRequest, Body: `{"error":"surprise","error_description":"?"}`},
			pairing.ErrUnexpectedAnswer,
		},
		{
			"a 4xx the flow does not define",
			dashtest.Answer{Status: http.StatusNotFound, Body: `<html>not found</html>`},
			pairing.ErrUnexpectedAnswer,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			server := dashtest.New(t, dashtest.Options{PollAnswers: []dashtest.Answer{dashtest.Pending(), tt.answer}})
			client := newClient(t, server.URL, &recordedWaits{})
			code, err := client.RequestCode(t.Context())
			if err != nil {
				t.Fatalf("RequestCode() failed: %v", err)
			}

			_, err = client.CollectKey(t.Context(), code)

			if !errors.Is(err, tt.want) {
				t.Errorf("CollectKey() error = %v, want %v", err, tt.want)
			}
			if got, want := server.Polls(), 2; got != want {
				t.Errorf("polls = %d, want %d", got, want)
			}
		})
	}
}

func TestCollectKeyRetriesWhenDashFailsWithoutAnAnswer(t *testing.T) {
	server := dashtest.New(t, dashtest.Options{
		PollAnswers: []dashtest.Answer{
			{Status: http.StatusBadGateway, Body: `<html>bad gateway</html>`},
			{Status: http.StatusBadGateway, Body: `<html>bad gateway</html>`},
			dashtest.Approved(),
		},
		APIKey:  "bench-key-1",
		BenchID: "bench-7",
	})
	waits := &recordedWaits{}
	client := newClient(t, server.URL, waits)
	code, err := client.RequestCode(t.Context())
	if err != nil {
		t.Fatalf("RequestCode() failed: %v", err)
	}

	paired, err := client.CollectKey(t.Context(), code)
	if err != nil {
		t.Fatalf("CollectKey() failed: %v", err)
	}

	if paired.APIKey != "bench-key-1" {
		t.Errorf("CollectKey() did not collect the key Dash issued")
	}
	want := []time.Duration{5 * time.Second, 10 * time.Second, 20 * time.Second}
	if diff := cmp.Diff(want, waits.waits); diff != "" {
		t.Errorf("waits between polls mismatch (-want +got):\n%s", diff)
	}
}

func TestCollectKeyRetriesWhenDashCannotBeReached(t *testing.T) {
	server := dashtest.New(t, dashtest.Options{})
	waits := &recordedWaits{}
	client := newClient(t, server.URL, waits)
	code, err := client.RequestCode(t.Context())
	if err != nil {
		t.Fatalf("RequestCode() failed: %v", err)
	}
	server.Close()
	ctx, cancel := context.WithCancel(t.Context())
	client, err = pairing.New(pairing.Options{
		BaseURL: server.URL,
		Wait: func(ctx context.Context, d time.Duration) error {
			waits.waits = append(waits.waits, d)
			if len(waits.waits) == 4 {
				cancel()
			}
			return ctx.Err()
		},
	})
	if err != nil {
		t.Fatalf("pairing.New() failed: %v", err)
	}
	waits.waits = nil

	_, err = client.CollectKey(ctx, code)

	if !errors.Is(err, context.Canceled) {
		t.Errorf("CollectKey() error = %v, want %v", err, context.Canceled)
	}
	want := []time.Duration{5 * time.Second, 10 * time.Second, 20 * time.Second, 40 * time.Second}
	if diff := cmp.Diff(want, waits.waits); diff != "" {
		t.Errorf("waits between polls mismatch (-want +got):\n%s", diff)
	}
}

func TestCollectKeyNamesWhyDashDeniedTheCode(t *testing.T) {
	denial := dashtest.Answer{
		Status: http.StatusBadRequest,
		Body:   `{"error":"access_denied","error_description":"Another person already has a bench with that name."}`,
	}
	server := dashtest.New(t, dashtest.Options{PollAnswers: []dashtest.Answer{denial}})
	client := newClient(t, server.URL, &recordedWaits{})
	code, err := client.RequestCode(t.Context())
	if err != nil {
		t.Fatalf("RequestCode() failed: %v", err)
	}

	_, err = client.CollectKey(t.Context(), code)

	if !errors.Is(err, pairing.ErrDenied) {
		t.Errorf("CollectKey() error = %v, want %v", err, pairing.ErrDenied)
	}
	if err == nil || !strings.Contains(err.Error(), "Another person already has a bench with that name.") {
		t.Errorf("CollectKey() error = %v, want it to say why", err)
	}
}

func TestCollectKeyReportsExpiryWhenTheCodeLifetimePasses(t *testing.T) {
	server := dashtest.New(t, dashtest.Options{PollAnswers: []dashtest.Answer{dashtest.Pending()}})
	client, err := pairing.New(pairing.Options{
		BaseURL: server.URL,
		Wait: func(ctx context.Context, _ time.Duration) error {
			<-ctx.Done()
			return ctx.Err()
		},
	})
	if err != nil {
		t.Fatalf("pairing.New() failed: %v", err)
	}
	code := pairing.DeviceCode{DeviceCode: "device-secret", ExpiresIn: 1, Interval: 5}

	_, err = client.CollectKey(t.Context(), code)

	if !errors.Is(err, pairing.ErrExpired) {
		t.Errorf("CollectKey() error = %v, want %v", err, pairing.ErrExpired)
	}
}

func TestPairedNeverPrintsTheKey(t *testing.T) {
	paired := pairing.Paired{APIKey: "bench-key-1", BenchID: "bench-7"}

	if got, want := paired.String(), `bench "bench-7"`; got != want {
		t.Errorf("String() = %q, want %q", got, want)
	}
}

func TestCollectKeyStillExpiresAfterThrottling(t *testing.T) {
	server := dashtest.New(t, dashtest.Options{PollAnswers: []dashtest.Answer{dashtest.TooManyRequests("30"), dashtest.Expired()}})
	client := newClient(t, server.URL, &recordedWaits{})
	code, err := client.RequestCode(t.Context())
	if err != nil {
		t.Fatalf("RequestCode() failed: %v", err)
	}

	_, err = client.CollectKey(t.Context(), code)

	if !errors.Is(err, pairing.ErrExpired) {
		t.Errorf("CollectKey() error = %v, want %v", err, pairing.ErrExpired)
	}
}
