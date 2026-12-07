package dash_test

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"slices"
	"strings"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
)

const contentHash = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"

func TestHasArtifactReadsHeadAsHeldOrNot(t *testing.T) {
	for status, want := range map[int]bool{http.StatusOK: true, http.StatusNotFound: false} {
		var method, path, auth string
		client := clientFor(t, func(w http.ResponseWriter, r *http.Request) {
			method, path, auth = r.Method, r.URL.Path, r.Header.Get("Authorization")
			w.WriteHeader(status)
		})

		got, err := client.HasArtifact(t.Context(), "bench-7", "secret", contentHash)
		if err != nil {
			t.Fatalf("HasArtifact() with status %d failed: %v", status, err)
		}
		if got != want {
			t.Errorf("HasArtifact() with status %d = %t, want %t", status, got, want)
		}
		if method != http.MethodHead || path != "/api/agents/bench-7/artifacts/"+contentHash || auth != "Bearer secret" {
			t.Errorf("HasArtifact() sent %s %s with %q, want HEAD of the content path under the key", method, path, auth)
		}
	}
}

func TestHasArtifactReportsARefusedKeyAndOtherStatuses(t *testing.T) {
	for status, check := range map[int]func(error) bool{
		http.StatusForbidden:           func(err error) bool { return errors.Is(err, dash.ErrKeyRejected) },
		http.StatusUnauthorized:        func(err error) bool { return errors.Is(err, dash.ErrKeyRejected) },
		http.StatusServiceUnavailable:  func(err error) bool { var s *dash.StatusError; return errors.As(err, &s) && s.Status == 503 },
		http.StatusInternalServerError: func(err error) bool { var s *dash.StatusError; return errors.As(err, &s) && s.Status == 500 },
	} {
		client := clientFor(t, func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(status) })

		_, err := client.HasArtifact(t.Context(), "bench-7", "secret", contentHash)
		if err == nil || !check(err) {
			t.Errorf("HasArtifact() with status %d error = %v, want the matching error", status, err)
		}
	}
}

func TestUploadArtifactPutsTheRawBytesWithTheMediaType(t *testing.T) {
	for _, status := range []int{http.StatusCreated, http.StatusOK} {
		var method, contentType, mediaType, auth, body string
		client := clientFor(t, func(w http.ResponseWriter, r *http.Request) {
			raw, _ := io.ReadAll(r.Body)
			method, contentType, mediaType, auth, body = r.Method, r.Header.Get("Content-Type"), r.Header.Get("X-Artifact-Media-Type"), r.Header.Get("Authorization"), string(raw)
			w.WriteHeader(status)
		})

		if err := client.UploadArtifact(t.Context(), "bench-7", "secret", contentHash, "text/markdown", []byte("# hi")); err != nil {
			t.Fatalf("UploadArtifact() with status %d failed: %v", status, err)
		}
		if method != http.MethodPut || contentType != "application/octet-stream" || mediaType != "text/markdown" || auth != "Bearer secret" || body != "# hi" {
			t.Errorf("UploadArtifact() sent %s %q %q %q %q, want a raw PUT with the media type under the key", method, contentType, mediaType, auth, body)
		}
	}
}

func TestUploadArtifactTellsPermanentRefusalsFromRetryableOnes(t *testing.T) {
	refused := func(issue string) func(error) bool {
		return func(err error) bool {
			var r *dash.ArtifactRefusedError
			return errors.As(err, &r) && r.Issue == issue
		}
	}
	cases := []struct {
		name   string
		status int
		body   string
		check  func(error) bool
	}{
		{"hash mismatch", http.StatusUnprocessableEntity, `{"issue":"hash-mismatch","message":"no"}`, refused("hash-mismatch")},
		{"media type", http.StatusUnprocessableEntity, `{"issue":"unsupported-media-type","message":"no"}`, refused("unsupported-media-type")},
		{"too large by 413", http.StatusRequestEntityTooLarge, ``, refused("too-large")},
		{"refused key", http.StatusForbidden, ``, func(err error) bool { return errors.Is(err, dash.ErrKeyRejected) }},
		{"outage", http.StatusServiceUnavailable, ``, func(err error) bool { return err != nil && !refused("")(err) && !errors.Is(err, dash.ErrKeyRejected) }},
		{"unreadable refusal", http.StatusUnprocessableEntity, `<html>`, func(err error) bool { return err != nil && !refused("")(err) }},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			client := clientFor(t, func(w http.ResponseWriter, r *http.Request) {
				w.WriteHeader(tc.status)
				_, _ = io.WriteString(w, tc.body)
			})

			err := client.UploadArtifact(t.Context(), "bench-7", "secret", contentHash, "text/markdown", []byte("x"))
			if !tc.check(err) {
				t.Errorf("UploadArtifact() with status %d error = %v, want the %s outcome", tc.status, err, tc.name)
			}
		})
	}
}

func TestSendMailboxNamesTheArtifactsAConflictSaysAreMissing(t *testing.T) {
	client := clientFor(t, func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusConflict)
		_, _ = io.WriteString(w, `{"code":"ARTIFACT_CONTENT_MISSING","hashes":[],"artifactIds":["b"]}`)
	})

	_, err := client.SendMailbox(t.Context(), "bench-7", "secret", []json.RawMessage{json.RawMessage(`{}`)})

	if !dash.ContentMissing(err) {
		t.Fatalf("SendMailbox() error = %v, want a 409", err)
	}
	if got := dash.MissingArtifacts(err); !slices.Equal(got, []string{"b"}) {
		t.Errorf("MissingArtifacts() = %v, want [b]", got)
	}
}

func TestContentMissingIsAMailboxConflict(t *testing.T) {
	if !dash.ContentMissing(&dash.StatusError{Path: "/m", Status: http.StatusConflict}) {
		t.Error("ContentMissing(409) = false, want true")
	}
	if dash.ContentMissing(&dash.StatusError{Path: "/m", Status: http.StatusServiceUnavailable}) || dash.ContentMissing(errors.New(strings.Repeat("x", 3))) {
		t.Error("ContentMissing(other) = true, want false")
	}
}
