package docker_test

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
)

const dockerVersion = `{"Version":"29.4.0","ApiVersion":"1.54","MinAPIVersion":"1.40","Os":"linux","Arch":"arm64",
"KernelVersion":"7.0.11-orbstack","Platform":{"Name":"Docker Engine - Community"},"Components":[{"Name":"Engine"},{"Name":"runc"}]}`

var mine = map[string]string{"task": "t1"}

type call struct {
	name   string
	invoke func(ctx context.Context, c *docker.Client) error
	method string
	path   string
	query  url.Values
	body   string
	status int
	reply  string
}

func only[T any](_ T, err error) error { return err }

func calls() []call {
	spec := docker.ContainerSpec{
		Name: "box", Image: "node:24-alpine", Command: []string{"node"}, Entrypoint: []string{"tini"},
		Env: []string{"HOME=/home/dash"}, User: "501:20", WorkingDir: "/workspace", Labels: mine, OpenStdin: true,
		Network: "net", Aliases: []string{"agent"},
		Mounts: []docker.Mount{{Type: docker.BindMount, Source: "/srv/clone", Target: "/workspace"}, {Type: docker.VolumeMount, Source: "store", Target: "/store", ReadOnly: true}},
		Limits: docker.Limits{NanoCPUs: 2e9, MemoryBytes: 1 << 30, PIDs: 256},
		Health: &docker.HealthCheck{Test: []string{"CMD", "true"}, Interval: time.Second, Retries: 3},
		CapAdd: []string{"CHOWN"},
	}
	return []call{
		{
			name:   "ping",
			invoke: func(ctx context.Context, c *docker.Client) error { return c.Ping(ctx) },
			method: "GET", path: "/_ping", status: 200, reply: "OK",
		},
		{
			name:   "read the engine version",
			invoke: func(ctx context.Context, c *docker.Client) error { return only(c.Version(ctx)) },
			method: "GET", path: "/version", status: 200, reply: dockerVersion,
		},
		{
			name: "inspect image",
			invoke: func(ctx context.Context, c *docker.Client) error {
				return only(c.InspectImage(ctx, "ghcr.io/org/base:v1"))
			},
			method: "GET", path: "/v1.44/images/ghcr.io/org/base:v1/json", status: 200, reply: `{"Id":"sha256:ab"}`,
		},
		{
			name:   "read image history",
			invoke: func(ctx context.Context, c *docker.Client) error { return only(c.ImageHistory(ctx, "base:v1")) },
			method: "GET", path: "/v1.44/images/base:v1/history", status: 200, reply: `[]`,
		},
		{
			name: "pull image",
			invoke: func(ctx context.Context, c *docker.Client) error {
				return c.PullImage(ctx, "localhost:5000/base:v1", nil)
			},
			method: "POST", path: "/v1.44/images/create",
			query: url.Values{"fromImage": {"localhost:5000/base"}, "tag": {"v1"}}, status: 200,
			reply: `{"status":"Status: Image is up to date for base:v1"}` + "\n",
		},
		{
			name:   "remove image",
			invoke: func(ctx context.Context, c *docker.Client) error { return c.RemoveImage(ctx, "dash-sandbox/repo:abc") },
			method: "DELETE", path: "/v1.44/images/dash-sandbox/repo:abc", status: 200, reply: `[]`,
		},
		{
			name:   "read the engine info",
			invoke: func(ctx context.Context, c *docker.Client) error { return only(c.Info(ctx)) },
			method: "GET", path: "/v1.44/info", status: 200, reply: `{"NCPU":8}`,
		},
		{
			name: "build image",
			invoke: func(ctx context.Context, c *docker.Client) error {
				return only(c.BuildImage(ctx, docker.BuildOptions{
					Context: strings.NewReader("tarball"), Dockerfile: ".dash/Dockerfile", Tags: []string{"dash-sandbox/repo:abc"},
					BuildArgs: map[string]string{"A": "b"}, Labels: mine, PullBase: true,
				}))
			},
			method: "POST", path: "/v1.44/build",
			query: url.Values{"version": {"2"}, "t": {"dash-sandbox/repo:abc"}, "dockerfile": {".dash/Dockerfile"}, "pull": {"1"}, "buildargs": {`{"A":"b"}`}, "labels": {`{"task":"t1"}`}},
			body:  "tarball", status: 200, reply: `{"id":"moby.image.id","aux":{"ID":"sha256:ab"}}` + "\n",
		},
		{
			name:   "prune images",
			invoke: func(ctx context.Context, c *docker.Client) error { return only(c.PruneImages(ctx, mine)) },
			method: "POST", path: "/v1.44/images/prune",
			query: url.Values{"filters": {`{"dangling":{"false":true},"label":{"task=t1":true}}`}}, status: 200, reply: `{"SpaceReclaimed":7}`,
		},
		{
			name: "prune the build cache",
			invoke: func(ctx context.Context, c *docker.Client) error {
				return only(c.PruneBuildCache(ctx, docker.CacheLimits{KeepBytes: 1024, MinUnused: 24 * time.Hour}))
			},
			method: "POST", path: "/v1.44/build/prune",
			query: url.Values{"keep-storage": {"1024"}, "filters": {`{"until":{"24h0m0s":true}}`}}, status: 200, reply: `{"SpaceReclaimed":7}`,
		},
		{
			name: "create network",
			invoke: func(ctx context.Context, c *docker.Client) error {
				return only(c.CreateNetwork(ctx, docker.NetworkSpec{Name: "net", Labels: mine}))
			},
			method: "POST", path: "/v1.44/networks/create",
			body: `{"Name":"net","Driver":"bridge","Labels":{"task":"t1"}}`, status: 201, reply: `{"Id":"n1"}`,
		},
		{
			name:   "remove network",
			invoke: func(ctx context.Context, c *docker.Client) error { return c.RemoveNetwork(ctx, "net") },
			method: "DELETE", path: "/v1.44/networks/net", status: 204,
		},
		{
			name:   "list networks",
			invoke: func(ctx context.Context, c *docker.Client) error { return only(c.ListNetworks(ctx, mine)) },
			method: "GET", path: "/v1.44/networks",
			query: url.Values{"filters": {`{"label":{"task=t1":true}}`}}, status: 200, reply: `[{"Id":"n1","Name":"net"}]`,
		},
		{
			name: "create volume",
			invoke: func(ctx context.Context, c *docker.Client) error {
				return c.CreateVolume(ctx, docker.VolumeSpec{Name: "store", Labels: mine})
			},
			method: "POST", path: "/v1.44/volumes/create", body: `{"Name":"store","Labels":{"task":"t1"}}`, status: 201, reply: `{}`,
		},
		{
			name:   "remove volume",
			invoke: func(ctx context.Context, c *docker.Client) error { return c.RemoveVolume(ctx, "store") },
			method: "DELETE", path: "/v1.44/volumes/store", status: 204,
		},
		{
			name:   "create container",
			invoke: func(ctx context.Context, c *docker.Client) error { return only(c.CreateContainer(ctx, spec)) },
			method: "POST", path: "/v1.44/containers/create", query: url.Values{"name": {"box"}},
			body: `{"Image":"node:24-alpine","Cmd":["node"],"Entrypoint":["tini"],"Env":["HOME=/home/dash"],"User":"501:20",
"WorkingDir":"/workspace","Labels":{"task":"t1"},"OpenStdin":true,"StdinOnce":true,"AttachStdin":true,"AttachStdout":true,"AttachStderr":true,"Tty":false,
"Healthcheck":{"Test":["CMD","true"],"Interval":1000000000,"Retries":3},
"HostConfig":{"RestartPolicy":{"Name":"no"},"Mounts":[{"Type":"bind","Source":"/srv/clone","Target":"/workspace"},{"Type":"volume","Source":"store","Target":"/store","ReadOnly":true}],
"NanoCpus":2000000000,"Memory":1073741824,"MemorySwap":1073741824,"PidsLimit":256,"NetworkMode":"net",
"CapDrop":["ALL"],"CapAdd":["CHOWN"],"SecurityOpt":["no-new-privileges"],"Init":true},
"NetworkingConfig":{"EndpointsConfig":{"net":{"Aliases":["agent"]}}}}`,
			status: 201, reply: `{"Id":"c1","Warnings":["no swap limit"]}`,
		},
		{
			name:   "start container",
			invoke: func(ctx context.Context, c *docker.Client) error { return c.StartContainer(ctx, "box") },
			method: "POST", path: "/v1.44/containers/box/start", status: 304,
		},
		{
			name:   "wait for container",
			invoke: func(ctx context.Context, c *docker.Client) error { return only(c.WaitContainer(ctx, "box")) },
			method: "POST", path: "/v1.44/containers/box/wait", status: 200, reply: `{"StatusCode":0}`,
		},
		{
			name:   "kill container",
			invoke: func(ctx context.Context, c *docker.Client) error { return c.KillContainer(ctx, "box") },
			method: "POST", path: "/v1.44/containers/box/kill", status: 204,
		},
		{
			name:   "inspect container",
			invoke: func(ctx context.Context, c *docker.Client) error { return only(c.InspectContainer(ctx, "box")) },
			method: "GET", path: "/v1.44/containers/box/json", status: 200, reply: `{"Id":"c1"}`,
		},
		{
			name:   "remove container",
			invoke: func(ctx context.Context, c *docker.Client) error { return c.RemoveContainer(ctx, "box") },
			method: "DELETE", path: "/v1.44/containers/box", query: url.Values{"force": {"1"}, "v": {"1"}}, status: 204,
		},
		{
			name:   "list containers",
			invoke: func(ctx context.Context, c *docker.Client) error { return only(c.ListContainers(ctx, mine)) },
			method: "GET", path: "/v1.44/containers/json",
			query: url.Values{"all": {"1"}, "filters": {`{"label":{"task=t1":true}}`}}, status: 200, reply: `[]`,
		},
	}
}

// versionFirst answers the version check some calls make, and hands every other
// call to next.
func versionFirst(tc call, next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/version" && tc.path != "/version" {
			_, _ = io.WriteString(w, dockerVersion)
			return
		}
		next(w, r)
	}
}

func jsonValue(t *testing.T, text string) any {
	t.Helper()

	var value any
	if err := json.Unmarshal([]byte(text), &value); err != nil {
		t.Fatalf("read JSON %q: %v", text, err)
	}
	return value
}

func TestClientSendsEachCall(t *testing.T) {
	for _, tc := range calls() {
		t.Run(tc.name, func(t *testing.T) {
			var mu sync.Mutex
			var method, path, body string
			var query url.Values
			client := fakeEngine(t, versionFirst(tc, func(w http.ResponseWriter, r *http.Request) {
				sent, _ := io.ReadAll(r.Body)
				mu.Lock()
				method, path, query, body = r.Method, r.URL.Path, r.URL.Query(), string(sent)
				mu.Unlock()
				w.WriteHeader(tc.status)
				_, _ = io.WriteString(w, tc.reply)
			}))

			if err := tc.invoke(t.Context(), client); err != nil {
				t.Fatalf("call failed: %v", err)
			}

			mu.Lock()
			defer mu.Unlock()
			if method != tc.method || path != tc.path {
				t.Errorf("sent %s %s, want %s %s", method, path, tc.method, tc.path)
			}
			if tc.name == "build image" && query.Get("buildid") == "" {
				t.Error("the build was sent with no ID")
			}
			query.Del("buildid")
			want := tc.query
			if want == nil {
				want = url.Values{}
			}
			if diff := cmp.Diff(want, query); diff != "" {
				t.Errorf("query (-want +got):\n%s", diff)
			}
			switch {
			case strings.HasPrefix(tc.body, "{"):
				if diff := cmp.Diff(jsonValue(t, tc.body), jsonValue(t, body)); diff != "" {
					t.Errorf("body (-want +got):\n%s", diff)
				}
			case body != tc.body:
				t.Errorf("body = %q, want %q", body, tc.body)
			}
		})
	}
}

func TestClientReportsARefusedCall(t *testing.T) {
	refusals := []struct {
		status int
		kind   error
	}{{404, docker.ErrNotFound}, {409, docker.ErrConflict}, {500, nil}}
	for _, tc := range calls() {
		for _, refusal := range refusals {
			t.Run(tc.name+" "+http.StatusText(refusal.status), func(t *testing.T) {
				client := fakeEngine(t, versionFirst(tc, answer(refusal.status, `{"message":"the engine says no"}`)))

				err := tc.invoke(t.Context(), client)

				var failed *docker.Error
				if !errors.As(err, &failed) {
					t.Fatalf("error = %v, want a *docker.Error", err)
				}
				if failed.Op != tc.name || failed.Status != refusal.status || failed.Message != "the engine says no" {
					t.Errorf("error = %+v, want op %q, status %d and the engine's message", failed, tc.name, refusal.status)
				}
				for _, kind := range []error{docker.ErrNotFound, docker.ErrConflict, docker.ErrUnavailable} {
					if errors.Is(err, kind) != (kind == refusal.kind) {
						t.Errorf("errors.Is(%v, %v) = %v", err, kind, errors.Is(err, kind))
					}
				}
			})
		}
	}
}

func TestClientStopsACallWhoseContextIsCancelled(t *testing.T) {
	for _, tc := range calls() {
		t.Run(tc.name, func(t *testing.T) {
			arrived := make(chan struct{}, 1)
			client := fakeEngine(t, versionFirst(tc, hang(arrived)))
			client.BuildCancelLimit = 100 * time.Millisecond
			ctx, cancel := context.WithCancel(t.Context())
			defer cancel()
			done := make(chan error, 1)
			go func() { done <- tc.invoke(ctx, client) }()

			<-arrived
			cancel()

			wantStopped(t, <-done, context.Canceled, tc.name)
		})
	}
}

func TestClientStopsACallAtItsTimeLimit(t *testing.T) {
	for _, tc := range calls() {
		if tc.name == "wait for container" {
			continue
		}
		t.Run(tc.name, func(t *testing.T) {
			client := fakeEngine(t, versionFirst(tc, hang(make(chan struct{}, 1))))
			client.CallTimeout, client.LongCallTimeout = 100*time.Millisecond, 100*time.Millisecond
			client.BuildCancelLimit = 100 * time.Millisecond

			wantStopped(t, tc.invoke(t.Context(), client), context.DeadlineExceeded, tc.name)
		})
	}
}

func wantStopped(t *testing.T, err, cause error, op string) {
	t.Helper()

	if !errors.Is(err, cause) || errors.Is(err, docker.ErrUnavailable) {
		t.Errorf("error = %v, want %v alone", err, cause)
	}
	if err != nil && (!strings.Contains(err.Error(), op) || strings.Contains(err.Error(), "/")) {
		t.Errorf("error = %q, want it to name %q and no path or URL", err, op)
	}
}

func TestWaitContainerOutlastsTheCallTimeLimit(t *testing.T) {
	release := make(chan struct{})
	client := fakeEngine(t, func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, "/wait") {
			w.WriteHeader(http.StatusOK)
			_ = http.NewResponseController(w).Flush()
			<-release
			_, _ = io.WriteString(w, `{"StatusCode":7}`)
			return
		}
		<-r.Context().Done()
	})
	client.CallTimeout = 50 * time.Millisecond
	code := make(chan int, 1)
	go func() {
		got, err := client.WaitContainer(t.Context(), "box")
		if err != nil {
			t.Errorf("WaitContainer() failed: %v", err)
		}
		code <- got
	}()

	if err := client.StartContainer(t.Context(), "box"); !errors.Is(err, context.DeadlineExceeded) {
		t.Errorf("StartContainer() = %v, want the time limit", err)
	}
	close(release)

	if got := <-code; got != 7 {
		t.Errorf("WaitContainer() = %d, want 7", got)
	}
}

func TestClientReadsTheAnswers(t *testing.T) {
	client := fakeEngine(t, func(w http.ResponseWriter, r *http.Request) {
		replies := map[string]string{
			"/version":                   dockerVersion,
			"/v1.44/images/base/json":    `{"Id":"sha256:ab","RepoTags":["base:v1"],"Size":5,"Config":{"Labels":{"task":"t1"},"OnBuild":["RUN true"]},"RootFS":{"Type":"layers","Layers":["sha256:l1","sha256:l2"]}}`,
			"/v1.44/images/base/history": `[{"Id":"sha256:ab","Size":0},{"Id":"<missing>","Size":5},{"Id":"<missing>"}]`,
			"/v1.44/networks":            `[{"Id":"n1","Name":"net","Labels":{"task":"t1"}}]`,
			"/v1.44/containers/create":   `{"Id":"c1","Warnings":["no swap limit"]}`,
			"/v1.44/containers/json":     `[{"Id":"c1","Names":["/box"],"Image":"base","State":"exited","Labels":{"task":"t1"}}]`,
			"/v1.44/containers/c1/json":  `{"Id":"c1","Name":"/box","Config":{"Labels":{"task":"t1"}},"State":{"Status":"exited","ExitCode":137,"OOMKilled":true,"Health":{"Status":"unhealthy"}}}`,
			"/v1.44/containers/c1/wait":  `{"StatusCode":1,"Error":{"Message":"the runtime broke"}}`,
		}
		_, _ = io.WriteString(w, replies[r.URL.Path])
	})
	ctx := t.Context()

	version, err := client.Version(ctx)
	wantVersion := docker.Version{Engine: "29.4.0", APIVersion: "1.54", MinAPIVersion: "1.40", OS: "linux", Arch: "arm64",
		KernelVersion: "7.0.11-orbstack", Platform: "Docker Engine - Community", Components: []string{"Engine", "runc"}}
	if diff := cmp.Diff(wantVersion, version); diff != "" || err != nil {
		t.Errorf("Version() error %v (-want +got):\n%s", err, diff)
	}
	image, err := client.InspectImage(ctx, "base")
	if diff := cmp.Diff(docker.Image{ID: "sha256:ab", Tags: []string{"base:v1"}, Size: 5, Labels: mine, OnBuild: []string{"RUN true"}, Layers: []string{"sha256:l1", "sha256:l2"}}, image); diff != "" || err != nil {
		t.Errorf("InspectImage() error %v (-want +got):\n%s", err, diff)
	}
	steps, err := client.ImageHistory(ctx, "base")
	if diff := cmp.Diff([]int64{0, 5, -1}, steps); diff != "" || err != nil {
		t.Errorf("ImageHistory() error %v (-want +got):\n%s", err, diff)
	}
	networks, err := client.ListNetworks(ctx, mine)
	if diff := cmp.Diff([]docker.Network{{ID: "n1", Name: "net", Labels: mine}}, networks); diff != "" || err != nil {
		t.Errorf("ListNetworks() error %v (-want +got):\n%s", err, diff)
	}
	created, err := client.CreateContainer(ctx, docker.ContainerSpec{Name: "box", Image: "base"})
	if diff := cmp.Diff(docker.Created{ID: "c1", Warnings: []string{"no swap limit"}}, created); diff != "" || err != nil {
		t.Errorf("CreateContainer() error %v (-want +got):\n%s", err, diff)
	}
	listed, err := client.ListContainers(ctx, mine)
	if diff := cmp.Diff([]docker.ContainerSummary{{ID: "c1", Names: []string{"box"}, Image: "base", State: "exited", Labels: mine}}, listed); diff != "" || err != nil {
		t.Errorf("ListContainers() error %v (-want +got):\n%s", err, diff)
	}
	state, err := client.InspectContainer(ctx, "c1")
	wantState := docker.Container{ID: "c1", Name: "box", Labels: mine, Status: "exited", ExitCode: 137, OOMKilled: true, Health: "unhealthy"}
	if diff := cmp.Diff(wantState, state); diff != "" || err != nil {
		t.Errorf("InspectContainer() error %v (-want +got):\n%s", err, diff)
	}
	if _, err := client.WaitContainer(ctx, "c1"); err == nil || !strings.Contains(err.Error(), "the runtime broke") {
		t.Errorf("WaitContainer() = %v, want the engine's error", err)
	}
}

func TestClientRefusesAnAnswerTooLargeToHold(t *testing.T) {
	client := fakeEngine(t, answer(200, `[{"Id":"`+strings.Repeat("a", 9<<20)+`"}]`))

	_, err := client.ListContainers(t.Context(), mine)

	if err == nil || !strings.Contains(err.Error(), "too large") {
		t.Errorf("ListContainers() = %.200v, want it refused as too large", err)
	}
}
