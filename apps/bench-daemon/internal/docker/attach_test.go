package docker_test

import (
	"bufio"
	"bytes"
	"context"
	"errors"
	"io"
	"net"
	"net/http"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
)

func attach(ctx context.Context, t *testing.T, client *docker.Client) docker.Stream {
	t.Helper()

	stream, err := client.AttachContainer(ctx, "box")
	if err != nil {
		t.Fatalf("AttachContainer() failed: %v", err)
	}
	t.Cleanup(func() { _ = stream.Close() })
	return stream
}

func TestAttachContainerAsksToTakeOverTheConnection(t *testing.T) {
	client := fakeEngine(t, func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "POST" || r.URL.Path != "/v1.44/containers/box/attach" || r.URL.RawQuery != "stderr=1&stdin=1&stdout=1&stream=1" {
			t.Errorf("sent %s %s", r.Method, r.URL)
		}
		if r.Header.Get("Connection") != "Upgrade" || r.Header.Get("Upgrade") != "tcp" {
			t.Errorf("headers = %v, want an upgrade to tcp", r.Header)
		}
		handOver(t, "", nil)(w, r)
	})

	stream := attach(t.Context(), t, client)

	if err := stream.CopyOutput(nil, nil); err != nil {
		t.Errorf("CopyOutput() = %v, want nil", err)
	}
}

func TestAttachedStreamCarriesInputAndOutput(t *testing.T) {
	first := frame(1, "early ") + frame(2, "warning")
	client := fakeEngine(t, handOver(t, first, func(conn *net.UnixConn, input io.Reader) {
		received, err := io.ReadAll(input)
		if err != nil {
			t.Errorf("read the input: %v", err)
		}
		_, _ = io.WriteString(conn, frame(1, "got "+string(received))+frame(1, ""))
	}))
	client.CallTimeout = 50 * time.Millisecond
	stream := attach(t.Context(), t, client)

	if err := client.StartContainer(t.Context(), "-"); !errors.Is(err, docker.ErrInvalidName) {
		t.Fatalf("StartContainer(-) = %v", err)
	}
	if _, err := io.WriteString(stream, "hello"); err != nil {
		t.Fatalf("Write() failed: %v", err)
	}
	if err := stream.CloseStdin(); err != nil {
		t.Fatalf("CloseStdin() failed: %v", err)
	}
	var stdout, stderr bytes.Buffer
	if err := stream.CopyOutput(&stdout, &stderr); err != nil {
		t.Fatalf("CopyOutput() failed: %v", err)
	}

	if stdout.String() != "early got hello" || stderr.String() != "warning" {
		t.Errorf("output = %q and %q, want %q and %q", stdout.String(), stderr.String(), "early got hello", "warning")
	}
}

func TestAttachedStreamOutlastsTheHandshakeTimeLimit(t *testing.T) {
	release := make(chan struct{})
	attached := handOver(t, "", func(conn *net.UnixConn, _ io.Reader) {
		<-release
		_, _ = io.WriteString(conn, frame(1, "late"))
	})
	client := fakeEngine(t, func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, "/attach") {
			attached(w, r)
			return
		}
		<-r.Context().Done()
	})
	client.CallTimeout = 50 * time.Millisecond
	stream := attach(t.Context(), t, client)

	if err := client.StartContainer(t.Context(), "box"); !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("StartContainer() = %v, want the time limit", err)
	}
	close(release)
	var stdout bytes.Buffer
	if err := stream.CopyOutput(&stdout, nil); err != nil || stdout.String() != "late" {
		t.Errorf("CopyOutput() = %q, %v; want late", stdout.String(), err)
	}
}

func TestAttachedStreamRefusesBrokenOutput(t *testing.T) {
	cases := []struct {
		name   string
		output string
		cut    bool
		says   string
	}{
		{"a header cut short", frame(1, "ok")[:5], true, "cut short"},
		{"a frame cut short", frame(1, "complete")[:12], true, "cut short"},
		{"a length far past the output", "\x01\x00\x00\x00\xff\xff\xff\xffab", true, "cut short"},
		{"an unknown kind", frame(9, "x"), false, "unknown kind"},
		{"input echoed back", frame(0, "x"), false, "unknown kind"},
		{"a set first padding byte", "\x01\x01\x00\x00\x00\x00\x00\x01x", false, "malformed header"},
		{"a set second padding byte", "\x01\x00\x01\x00\x00\x00\x00\x01x", false, "malformed header"},
		{"a set third padding byte", "\x01\x00\x00\x01\x00\x00\x00\x01x", false, "malformed header"},
		{"the engine's own error", frame(3, "log driver failed for https://r.example.com/a?token=s "+strings.Repeat("x", 1<<20)), false, "log driver failed for https://r.example.com/a "},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			stream := attach(t.Context(), t, fakeEngine(t, handOver(t, tc.output, nil)))

			err := stream.CopyOutput(io.Discard, io.Discard)

			if err == nil || !strings.Contains(err.Error(), tc.says) || len(err.Error()) > 1100 {
				t.Fatalf("CopyOutput() = %.200v, want a short error saying %q", err, tc.says)
			}
			if errors.Is(err, io.ErrUnexpectedEOF) != tc.cut {
				t.Errorf("errors.Is(%v, io.ErrUnexpectedEOF) = %v, want %v", err, !tc.cut, tc.cut)
			}
		})
	}
}

func TestAttachedStreamMasksAValueItCutShort(t *testing.T) {
	certificate := strings.Repeat("0123456789", 400)
	const database = "postgres://app:fake-password@db.internal/app"
	broken := frame(3, certificate+strings.Repeat(" ", 70)+database)
	attached := handOver(t, broken, nil)
	client := fakeEngine(t, func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, "/attach") {
			attached(w, r)
			return
		}
		_, _ = io.WriteString(w, `{"Id":"`+strings.Repeat("c", 64)+`"}`)
	})
	env := []string{"CERT=" + certificate, "DB_USER=postgres", "DATABASE_URL=" + database}
	if _, err := client.CreateContainer(t.Context(), docker.ContainerSpec{Name: "box", Image: "base", Env: env}); err != nil {
		t.Fatalf("CreateContainer() failed: %v", err)
	}

	err := attach(t.Context(), t, client).CopyOutput(nil, nil)

	var failed *docker.Error
	if !errors.As(err, &failed) || failed.Message != "[redacted]" {
		t.Errorf("CopyOutput() = %v, want only the certificate's mask", err)
	}
}

type fullWriter struct{ err error }

func (w fullWriter) Write([]byte) (int, error) { return 0, w.err }

func TestAttachedStreamPassesOnAWritersError(t *testing.T) {
	full := errors.New("disk full")
	stream := attach(t.Context(), t, fakeEngine(t, handOver(t, frame(1, "x"), nil)))

	if err := stream.CopyOutput(fullWriter{full}, nil); !errors.Is(err, full) {
		t.Errorf("CopyOutput() = %v, want %v", err, full)
	}
}

// openOutput attaches to a container that prints one line and then stays
// quiet, and reports once CopyOutput has delivered the line.
func openOutput(ctx context.Context, t *testing.T) (docker.Stream, <-chan error) {
	t.Helper()

	client := fakeEngine(t, handOver(t, frame(1, "ready\n"), func(_ *net.UnixConn, input io.Reader) {
		_, _ = io.Copy(io.Discard, input)
	}))
	stream := attach(ctx, t, client)
	reader, writer := io.Pipe()
	done := make(chan error, 1)
	go func() { done <- stream.CopyOutput(writer, nil) }()
	if _, err := bufio.NewReader(reader).ReadString('\n'); err != nil {
		t.Fatalf("read the first line: %v", err)
	}
	return stream, done
}

func TestCancellingTheContextClosesAnAttachedStream(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	stream, done := openOutput(ctx, t)

	cancel()

	if err := <-done; !errors.Is(err, context.Canceled) || strings.Contains(err.Error(), "sock") {
		t.Errorf("CopyOutput() = %v, want context.Canceled and no socket", err)
	}
	if _, err := stream.Write([]byte("x")); !errors.Is(err, context.Canceled) {
		t.Errorf("Write() = %v, want context.Canceled", err)
	}
}

func TestClosingAnAttachedStreamEndsItsOutput(t *testing.T) {
	stream, done := openOutput(t.Context(), t)

	var closers sync.WaitGroup
	for range 4 {
		closers.Go(func() {
			if err := stream.Close(); err != nil {
				t.Errorf("Close() = %v", err)
			}
		})
	}
	closers.Wait()

	if err := <-done; err != nil && (!errors.Is(err, docker.ErrUnavailable) || strings.Contains(err.Error(), "sock")) {
		t.Errorf("CopyOutput() = %v, want nil or ErrUnavailable with no socket", err)
	}
}

func TestAttachContainerReportsWhyItFailed(t *testing.T) {
	missing := fakeEngine(t, answer(404, `{"message":"No such container: box"}`))
	if _, err := missing.AttachContainer(t.Context(), "box"); !errors.Is(err, docker.ErrNotFound) {
		t.Errorf("AttachContainer() of a missing container = %v, want ErrNotFound", err)
	}

	silent := fakeEngine(t, hang(make(chan struct{}, 1)))
	silent.CallTimeout = 50 * time.Millisecond
	_, err := silent.AttachContainer(t.Context(), "box")
	wantStopped(t, err, context.DeadlineExceeded, "attach to container")

	arrived := make(chan struct{}, 1)
	slow := fakeEngine(t, hang(arrived))
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	go func() {
		<-arrived
		cancel()
	}()
	_, err = slow.AttachContainer(ctx, "box")
	wantStopped(t, err, context.Canceled, "attach to container")
}
