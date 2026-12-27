package docker_test

import (
	"context"
	"errors"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
)

// bench is every place a Client looks for an engine, each inside one folder.
type bench struct {
	sockets docker.Sockets
	paths   []string
}

func newBench(t *testing.T) bench {
	t.Helper()

	dir := shortDir(t)
	env := map[string]string{"DOCKER_HOST": "unix://" + dir + "/host.sock", "XDG_RUNTIME_DIR": dir + "/run"}
	return bench{
		sockets: docker.Sockets{Env: func(name string) string { return env[name] }, Home: dir + "/home", System: dir + "/system.sock"},
		paths: []string{
			dir + "/host.sock",
			dir + "/system.sock",
			dir + "/home/.orbstack/run/docker.sock",
			dir + "/home/.docker/run/docker.sock",
			dir + "/run/docker.sock",
		},
	}
}

// named is an engine that answers Version with its own name.
func named(name string) http.HandlerFunc {
	return func(w http.ResponseWriter, _ *http.Request) {
		_, _ = io.WriteString(w, `{"Version":"`+name+`"}`)
	}
}

func reaches(t *testing.T, client *docker.Client, want string) {
	t.Helper()

	got, err := client.Version(t.Context())
	if err != nil || got.Engine != want {
		t.Errorf("Version() = %q, %v; want the engine at %s", got.Engine, err, want)
	}
}

func TestClientTriesTheSocketsInOrder(t *testing.T) {
	names := []string{"DOCKER_HOST", "the system socket", "OrbStack", "Docker Desktop", "the rootless engine"}
	for first, name := range names {
		t.Run(name, func(t *testing.T) {
			b := newBench(t)
			for i := first; i < len(names); i++ {
				serve(t, b.paths[i], named(names[i]))
			}

			reaches(t, docker.New(b.sockets), name)
		})
	}
}

func TestClientPassesASocketNothingListensOn(t *testing.T) {
	b := newBench(t)
	listener, err := net.ListenUnix("unix", &net.UnixAddr{Name: b.paths[0], Net: "unix"})
	if err != nil {
		t.Fatal(err)
	}
	listener.SetUnlinkOnClose(false)
	if err := listener.Close(); err != nil {
		t.Fatal(err)
	}
	serve(t, b.paths[1], named("system"))

	reaches(t, docker.New(b.sockets), "system")
}

func TestClientSkipsADockerHostThatIsNotAUnixSocket(t *testing.T) {
	dir := shortDir(t)
	serve(t, dir+"/system.sock", named("system"))
	for _, host := range []string{"", "tcp://127.0.0.1:2375", "ssh://elsewhere", "unix://", dir + "/no-scheme.sock"} {
		env := func(name string) string {
			if name == "DOCKER_HOST" {
				return host
			}
			return ""
		}

		reaches(t, docker.New(docker.Sockets{Env: env, System: dir + "/system.sock"}), "system")
	}
}

func TestClientFindsAnEngineThatComesUpLaterAndStaysWithIt(t *testing.T) {
	b := newBench(t)
	client := docker.New(b.sockets)

	err := client.Ping(t.Context())
	if !errors.Is(err, docker.ErrUnavailable) || errors.Is(err, docker.ErrPermissionDenied) || strings.Contains(err.Error(), "sock") {
		t.Errorf("Ping() with no engine = %v, want ErrUnavailable and no path", err)
	}

	stopLater := serve(t, b.paths[3], named("later"))
	reaches(t, client, "later")

	serve(t, b.paths[1], named("earlier in the list"))
	reaches(t, client, "later")

	stopLater()
	reaches(t, client, "earlier in the list")
}

func TestAPingThatRunsOutOfTimeForgetsTheSocket(t *testing.T) {
	b := newBench(t)
	var silent atomic.Bool
	answers := named("OrbStack")
	serve(t, b.paths[2], func(w http.ResponseWriter, r *http.Request) {
		if silent.Load() {
			<-r.Context().Done()
			return
		}
		answers(w, r)
	})
	client := docker.New(b.sockets)
	reaches(t, client, "OrbStack")

	silent.Store(true)
	serve(t, b.paths[1], named("system"))
	client.CallTimeout = 200 * time.Millisecond
	for range 2 {
		if _, err := client.Version(t.Context()); !errors.Is(err, context.DeadlineExceeded) {
			t.Fatalf("Version() = %v, want the time limit of the socket in use", err)
		}
	}
	if err := client.Ping(t.Context()); !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("Ping() = %v, want the time limit", err)
	}

	client.CallTimeout = 0
	reaches(t, client, "system")
}

func TestClientWithNoSocketsFindsNoEngine(t *testing.T) {
	if err := docker.New(docker.Sockets{}).Ping(t.Context()); !errors.Is(err, docker.ErrUnavailable) {
		t.Errorf("Ping() = %v, want ErrUnavailable", err)
	}
}

func TestClientSaysWhenItMayNotOpenTheSocket(t *testing.T) {
	if os.Geteuid() == 0 {
		t.Skip("root opens any socket")
	}
	dir := shortDir(t)
	path := filepath.Join(dir, "locked", "docker.sock")
	serve(t, path, named("locked"))
	if err := os.Chmod(filepath.Dir(path), 0); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.Chmod(filepath.Dir(path), 0o700) })

	err := docker.New(docker.Sockets{System: path, Home: dir}).Ping(t.Context())

	if !errors.Is(err, docker.ErrPermissionDenied) || !errors.Is(err, docker.ErrUnavailable) || strings.Contains(err.Error(), dir) {
		t.Errorf("Ping() = %v, want ErrPermissionDenied and ErrUnavailable and no path", err)
	}
}
