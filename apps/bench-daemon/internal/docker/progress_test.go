package docker_test

import (
	"context"
	"errors"
	"io"
	"net/http"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
)

const trace = `{"id":"moby.buildkit.trace","aux":"CmcKR3NoYTI1Ng=="}` + "\n"

func build(ctx context.Context, c *docker.Client) (string, error) {
	return c.BuildImage(ctx, docker.BuildOptions{Context: strings.NewReader("tar")})
}

func TestBuildImageAnswersTheImageIDFromTheStream(t *testing.T) {
	client := fakeEngine(t, answer(200, trace+`{"id":"moby.image.id","aux":{"ID":"sha256:ab"}}`+"\n\r\n"+trace))
	var steps []docker.Progress

	id, err := client.BuildImage(t.Context(), docker.BuildOptions{
		Context:  strings.NewReader("tar"),
		Progress: func(step docker.Progress) { steps = append(steps, step) },
	})

	if id != "sha256:ab" || err != nil {
		t.Errorf("BuildImage() = %q, %v; want sha256:ab", id, err)
	}
	want := []docker.Progress{{ID: "moby.buildkit.trace"}, {ID: "moby.image.id"}, {ID: "moby.buildkit.trace"}}
	if diff := cmp.Diff(want, steps); diff != "" {
		t.Errorf("progress (-want +got):\n%s", diff)
	}
}

func TestPullAndBuildFailWhenTheStreamDoesNotFinish(t *testing.T) {
	pull := func(ctx context.Context, c *docker.Client) error { return c.PullImage(ctx, "base:v1", nil) }
	built := func(ctx context.Context, c *docker.Client) error { return only(build(ctx, c)) }
	cutConnection := func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.Copy(io.Discard, r.Body)
		_, _ = io.WriteString(w, `{"status":"Status: Downloaded newer image for base"}`+"\n"+`{"id":"moby.image.id","aux":{"ID":"sha256:ab"}}`+"\n")
		_ = http.NewResponseController(w).Flush()
		panic(http.ErrAbortHandler)
	}
	cases := []struct {
		name    string
		handler http.HandlerFunc
		invoke  func(ctx context.Context, c *docker.Client) error
		says    string
		cut     bool
	}{
		{"a pull that fails", answer(200, `{"status":"Pulling"}`+"\n"+`{"error":"manifest unknown","errorDetail":{"message":"manifest unknown"}}`), pull, "manifest unknown", false},
		{"a build that fails", answer(200, trace+`{"errorDetail":{"code":1,"message":"exit code: 1"},"error":"exit code: 1"}`), built, "exit code: 1", false},
		{"an error with no detail", answer(200, `{"error":"no space left"}`), pull, "no space left", false},
		{"a pull with no end", answer(200, `{"status":"Downloading","id":"a"}`), pull, "ended before", true},
		{"a build with no image", answer(200, trace), built, "ended before", true},
		{"half a line", answer(200, `{"status":"Downl`), pull, "ended before", true},
		{"a pull cut off", cutConnection, pull, "ended before", true},
		{"a build cut off", cutConnection, built, "ended before", true},
		{"a line too long", answer(200, `{"status":"`+strings.Repeat("a", 9<<20)+`"}`), pull, "too long", false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			err := tc.invoke(t.Context(), fakeEngine(t, tc.handler))

			if err == nil || !strings.Contains(err.Error(), tc.says) {
				t.Fatalf("error = %.200v, want one saying %q", err, tc.says)
			}
			if errors.Is(err, io.ErrUnexpectedEOF) != tc.cut {
				t.Errorf("errors.Is(%v, io.ErrUnexpectedEOF) = %v, want %v", err, !tc.cut, tc.cut)
			}
		})
	}
}

type brokenReader struct{ err error }

func (r brokenReader) Read([]byte) (int, error) { return 0, r.err }

func TestBuildImageSaysWhenTheContextCannotBeRead(t *testing.T) {
	broken := errors.New("open /private/source: gone")
	client := fakeEngine(t, answer(200, ""))

	_, err := client.BuildImage(t.Context(), docker.BuildOptions{Context: brokenReader{broken}})

	if !errors.Is(err, broken) || errors.Is(err, docker.ErrUnavailable) || strings.Contains(err.Error(), "/private") {
		t.Errorf("BuildImage() = %v, want the reader's error matched and not quoted", err)
	}
}

func TestBuildImageEndsWhileTheContextIsStillBeingRead(t *testing.T) {
	refuse := func(w http.ResponseWriter, _ *http.Request) {
		_ = http.NewResponseController(w).EnableFullDuplex()
		w.WriteHeader(http.StatusInternalServerError)
		_, _ = io.WriteString(w, `{"message":"no"}`)
		_ = http.NewResponseController(w).Flush()
	}
	drain := func(_ http.ResponseWriter, r *http.Request) {
		_, _ = io.Copy(io.Discard, r.Body)
		<-r.Context().Done()
	}
	cases := []struct {
		name    string
		handler http.HandlerFunc
		limit   time.Duration
		cancel  bool
		want    error
	}{
		{"at the time limit", drain, 100 * time.Millisecond, false, context.DeadlineExceeded},
		{"when cancelled", drain, time.Hour, true, context.Canceled},
		{"when the engine refuses", refuse, time.Hour, false, nil},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			client := fakeEngine(t, tc.handler)
			client.LongCallTimeout, client.BuildCancelLimit = tc.limit, time.Hour
			source := &stalledReader{reading: make(chan struct{}), release: make(chan struct{})}
			t.Cleanup(func() { close(source.release) })
			ctx, cancel := context.WithCancel(t.Context())
			defer cancel()
			if tc.cancel {
				go func() {
					<-source.reading
					cancel()
				}()
			}

			_, err := client.BuildImage(ctx, docker.BuildOptions{Context: source})

			if err == nil || (tc.want != nil && !errors.Is(err, tc.want)) {
				t.Errorf("BuildImage() = %v, want %v", err, tc.want)
			}
			if source.closed.Load() {
				t.Error("BuildImage() closed the caller's context")
			}
		})
	}
}

// stalledReader blocks in Read until released.
type stalledReader struct {
	reading chan struct{}
	release chan struct{}
	once    sync.Once
	closed  atomic.Bool
}

func (r *stalledReader) Read([]byte) (int, error) {
	r.once.Do(func() { close(r.reading) })
	<-r.release
	return 0, io.EOF
}

func (r *stalledReader) Close() error {
	r.closed.Store(true)
	return nil
}

func TestPullAndBuildStopAtABadLineWhileTheStreamStaysOpen(t *testing.T) {
	cases := map[string]string{
		"a line that is not JSON": "nonsense\n",
		"an error line":           `{"error":"no"}` + "\n",
		"a line too long":         strings.Repeat("a", 9<<20),
	}
	for name, sent := range cases {
		t.Run(name, func(t *testing.T) {
			client := fakeEngine(t, func(w http.ResponseWriter, r *http.Request) {
				_, _ = io.Copy(io.Discard, r.Body)
				_, _ = io.WriteString(w, sent)
				_ = http.NewResponseController(w).Flush()
				<-r.Context().Done()
			})
			ctx, cancel := context.WithTimeout(t.Context(), 20*time.Second)
			defer cancel()

			pullErr := client.PullImage(ctx, "base:v1", nil)
			_, buildErr := build(ctx, client)

			if pullErr == nil || buildErr == nil || ctx.Err() != nil {
				t.Errorf("PullImage() = %.100v, BuildImage() = %.100v; want both to fail before the stream ends", pullErr, buildErr)
			}
		})
	}
}
