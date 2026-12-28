package docker_test

import (
	"encoding/binary"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
)

// shortDir is a temporary folder whose sockets fit the 104 bytes macOS gives a
// unix socket's path.
func shortDir(t *testing.T) string {
	t.Helper()

	dir, err := os.MkdirTemp("/tmp", "dkr")
	if err != nil {
		t.Fatalf("make a temporary folder: %v", err)
	}
	t.Cleanup(func() { _ = os.RemoveAll(dir) })
	return dir
}

// serve runs handler on a unix socket at path until stop or the test ends.
func serve(t *testing.T, path string, handler http.HandlerFunc) (stop func()) {
	t.Helper()

	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		t.Fatalf("make the socket's folder: %v", err)
	}
	listener, err := net.Listen("unix", path)
	if err != nil {
		t.Fatalf("listen on %s: %v", path, err)
	}
	server := &http.Server{Handler: handler}
	done := make(chan struct{})
	go func() {
		defer close(done)
		_ = server.Serve(listener)
	}()
	stop = func() {
		_ = server.Close()
		<-done
	}
	t.Cleanup(stop)
	return stop
}

// fakeEngine is a Client whose only socket is served by handler.
func fakeEngine(t *testing.T, handler http.HandlerFunc) *docker.Client {
	t.Helper()

	path := filepath.Join(shortDir(t), "docker.sock")
	serve(t, path, handler)
	return docker.New(docker.Sockets{System: path})
}

// answer replies to every call with status and body.
func answer(status int, body string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.Copy(io.Discard, r.Body)
		w.WriteHeader(status)
		_, _ = io.WriteString(w, body)
	}
}

// uncalled fails the test if the engine is called at all.
func uncalled(t *testing.T) http.HandlerFunc {
	return func(_ http.ResponseWriter, r *http.Request) {
		t.Errorf("the engine was called: %s %s", r.Method, r.URL)
	}
}

// hang reports the call on arrived, then never answers it.
func hang(arrived chan<- struct{}) http.HandlerFunc {
	return func(_ http.ResponseWriter, r *http.Request) {
		_, _ = io.Copy(io.Discard, r.Body)
		select {
		case arrived <- struct{}{}:
		default:
		}
		<-r.Context().Done()
	}
}

// frame is one piece of the stream an engine multiplexes.
func frame(kind byte, payload string) string {
	header := make([]byte, 8)
	header[0] = kind
	binary.BigEndian.PutUint32(header[4:], uint32(len(payload)))
	return string(header) + payload
}

const upgraded = "HTTP/1.1 101 UPGRADED\r\nConnection: Upgrade\r\nUpgrade: tcp\r\n\r\n"

// handOver takes over the connection as an engine does for an attach, writing
// the response headers and first together, then runs session. The connection
// is closed when session returns. A client that stops reading fails the write,
// which is not the test's concern.
func handOver(t *testing.T, first string, session func(conn *net.UnixConn, input io.Reader)) http.HandlerFunc {
	return func(w http.ResponseWriter, _ *http.Request) {
		conn, buffered, err := http.NewResponseController(w).Hijack()
		if err != nil {
			t.Errorf("hijack: %v", err)
			return
		}
		defer func() { _ = conn.Close() }()
		if _, err := io.WriteString(conn, upgraded+first); err != nil {
			return
		}
		if session != nil {
			session(conn.(*net.UnixConn), buffered)
		}
	}
}
