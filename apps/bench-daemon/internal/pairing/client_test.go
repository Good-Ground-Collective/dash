package pairing_test

import (
	"context"
	"errors"
	"net/http"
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
			"a body that is not a flow answer",
			dashtest.Answer{Status: http.StatusBadGateway, Body: `<html>bad gateway</html>`},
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
