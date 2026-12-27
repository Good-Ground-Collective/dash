package docker_test

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
)

func TestClientRefusesABadNameBeforeCalling(t *testing.T) {
	client := fakeEngine(t, uncalled(t))
	ctx := t.Context()
	refused := func(name string, errs map[string]error) {
		for call, err := range errs {
			if !errors.Is(err, docker.ErrInvalidName) {
				t.Errorf("%s of %q = %v, want ErrInvalidName", call, name, err)
			}
		}
	}

	for _, name := range []string{"", "..", "a/b", "a b", "a?force=1", "-a", strings.Repeat("a", 256)} {
		refused(name, map[string]error{
			"remove network":   client.RemoveNetwork(ctx, name),
			"remove volume":    client.RemoveVolume(ctx, name),
			"start container":  client.StartContainer(ctx, name),
			"kill container":   client.KillContainer(ctx, name),
			"remove container": client.RemoveContainer(ctx, name),
			"wait":             only(client.WaitContainer(ctx, name)),
			"inspect":          only(client.InspectContainer(ctx, name)),
			"attach":           only(client.AttachContainer(ctx, name)),
			"create network":   only(client.CreateNetwork(ctx, docker.NetworkSpec{Name: name})),
			"create volume":    client.CreateVolume(ctx, docker.VolumeSpec{Name: name}),
			"create container": only(client.CreateContainer(ctx, docker.ContainerSpec{Name: name, Image: "base"})),
		})
	}
	for _, ref := range []string{"", "..", "../x", "a/../b", "a b", "a?force=1", "-a", "Base:v1", "base:v1/json", strings.Repeat("a", 600)} {
		refused(ref, map[string]error{
			"create with image": only(client.CreateContainer(ctx, docker.ContainerSpec{Name: "box", Image: ref})),
			"inspect image":     only(client.InspectImage(ctx, ref)),
			"pull":              client.PullImage(ctx, ref, "", nil),
			"remove image":      client.RemoveImage(ctx, ref),
			"build tag":         only(client.BuildImage(ctx, docker.BuildOptions{Context: strings.NewReader(""), Tags: []string{ref}})),
		})
	}
}

func TestPullImageNeedsATagOrADigest(t *testing.T) {
	digest := "sha256:" + strings.Repeat("a", 64)
	cases := []struct {
		ref, repository, tag string
	}{
		{"base:v1", "base", "v1"},
		{"ghcr.io/org/base@" + digest, "ghcr.io/org/base", digest},
		{"base:v1@" + digest, "base", digest},
		{"localhost:5000/x:2", "localhost:5000/x", "2"},
		{"localhost:5000/x", "", ""},
		{"base", "", ""},
		{digest, "", ""},
		{"https://ghcr.io/org/base:v1", "", ""},
	}
	for _, tc := range cases {
		t.Run(tc.ref, func(t *testing.T) {
			client := fakeEngine(t, func(w http.ResponseWriter, r *http.Request) {
				if got := r.URL.Query(); got.Get("fromImage") != tc.repository || got.Get("tag") != tc.tag {
					t.Errorf("pulled %q tag %q, want %q tag %q", got.Get("fromImage"), got.Get("tag"), tc.repository, tc.tag)
				}
				if r.Header.Get("X-Registry-Auth") != "" || r.Header.Get("Authorization") != "" {
					t.Error("the pull sent a credential")
				}
				_, _ = io.WriteString(w, `{"status":"Status: Downloaded newer image for it"}`)
			})

			err := client.PullImage(t.Context(), tc.ref, "", nil)

			if refused := tc.tag == ""; errors.Is(err, docker.ErrInvalidName) != refused || (err != nil) != refused {
				t.Errorf("PullImage(%q) = %v, want refused %v", tc.ref, err, refused)
			}
		})
	}
}

func TestListsAndPrunesRefuseAFilterThatMatchesTooMuch(t *testing.T) {
	client := fakeEngine(t, uncalled(t))
	ctx := t.Context()
	for _, labels := range []map[string]string{nil, {}, {"task": ""}, {"": "t1"}, {"task": "t1", "claim": " "}, {"a=b": "c"}} {
		errs := []error{
			only(client.PruneImages(ctx, labels)),
			only(client.ListNetworks(ctx, labels)),
			only(client.ListContainers(ctx, labels)),
		}
		for _, err := range errs {
			if !errors.Is(err, docker.ErrNoLabels) {
				t.Errorf("filter %v = %v, want ErrNoLabels", labels, err)
			}
		}
	}
}

func TestPruneBuildCacheRefusesToRunUnbounded(t *testing.T) {
	client := fakeEngine(t, uncalled(t))
	for _, limits := range []docker.CacheLimits{
		{},
		{KeepBytes: 1},
		{MinUnused: time.Hour},
		{KeepBytes: -1, MinUnused: time.Hour},
		{KeepBytes: 1, MinUnused: -time.Hour},
		{KeepBytes: 1, MinUnused: time.Millisecond},
	} {
		if _, err := client.PruneBuildCache(t.Context(), limits); !errors.Is(err, docker.ErrUnboundedPrune) {
			t.Errorf("PruneBuildCache(%+v) = %v, want ErrUnboundedPrune", limits, err)
		}
	}
}

func TestPruneBuildCacheCallsOnlyAnEngineThatHonoursItsLimits(t *testing.T) {
	cases := []struct {
		name    string
		version string
		want    error
	}{
		{"Podman", `{"ApiVersion":"1.44","Components":[{"Name":"Podman Engine"}]}`, docker.ErrForeignEngine},
		{"no components", `{"ApiVersion":"1.54"}`, docker.ErrForeignEngine},
		{"too old", `{"ApiVersion":"1.43","Components":[{"Name":"Engine"}]}`, docker.ErrEngineTooOld},
		{"too new", `{"ApiVersion":"1.60","MinAPIVersion":"1.50","Components":[{"Name":"Engine"}]}`, docker.ErrEngineTooNew},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			client := fakeEngine(t, func(w http.ResponseWriter, r *http.Request) {
				if r.URL.Path != "/version" {
					t.Errorf("the engine was called: %s %s", r.Method, r.URL)
				}
				_, _ = io.WriteString(w, tc.version)
			})

			_, err := client.PruneBuildCache(t.Context(), docker.CacheLimits{KeepBytes: 1, MinUnused: time.Hour})

			if !errors.Is(err, tc.want) {
				t.Errorf("PruneBuildCache() = %v, want %v", err, tc.want)
			}
		})
	}
}

func TestCheckAPIComparesVersionsAsNumbers(t *testing.T) {
	cases := []struct {
		api, minimum string
		want         error
	}{
		{"1.54", "1.40", nil},
		{"1.44", "1.44", nil},
		{"1.100", "1.24", nil},
		{"2.0", "", nil},
		{"1.9", "1.0", docker.ErrEngineTooOld},
		{"", "", docker.ErrEngineTooOld},
		{"1.60", "1.45", docker.ErrEngineTooNew},
		{"2.1", "1.100", docker.ErrEngineTooNew},
	}
	for _, tc := range cases {
		if got := (docker.Version{APIVersion: tc.api, MinAPIVersion: tc.minimum}).CheckAPI(); !errors.Is(got, tc.want) {
			t.Errorf("CheckAPI(%q, %q) = %v, want %v", tc.api, tc.minimum, got, tc.want)
		}
	}
}

func TestErrorsNeverQuoteTheValuesACallWasGiven(t *testing.T) {
	const long, short = `p4ss"word-value`, "s3cr"
	said := `bad value ` + long + ` and ` + short + ` from https://cdn.example.com/blob?sig=abc123&exp=1 done`
	quoted, escaped := `{"message":"bad value p4ss\"word-value and s3cr from https://cdn.example.com/blob?sig=abc123&exp=1 done"}`,
		`p4ss\"word-value`
	calls := map[string]struct {
		reply  string
		status int
		invoke func(ctx context.Context, c *docker.Client) error
	}{
		"create container": {quoted, 500, func(ctx context.Context, c *docker.Client) error {
			return only(c.CreateContainer(ctx, docker.ContainerSpec{Name: "box", Image: "base", Env: []string{"A=" + long, "B=" + short, "C=", "D"}}))
		}},
		"create container, plain text": {said, 400, func(ctx context.Context, c *docker.Client) error {
			return only(c.CreateContainer(ctx, docker.ContainerSpec{Name: "box", Image: "base", Env: []string{"A=" + long, "B=" + short}}))
		}},
		"build, refused": {quoted, 500, func(ctx context.Context, c *docker.Client) error {
			return only(c.BuildImage(ctx, docker.BuildOptions{Context: strings.NewReader(""), BuildArgs: map[string]string{"A": long, "B": short}}))
		}},
		"build, inside the stream": {`{"errorDetail":` + quoted + `,"error":"x"}`, 200, func(ctx context.Context, c *docker.Client) error {
			return only(c.BuildImage(ctx, docker.BuildOptions{Context: strings.NewReader(""), BuildArgs: map[string]string{"A": long, "B": short}}))
		}},
	}
	for name, tc := range calls {
		t.Run(name, func(t *testing.T) {
			client := fakeEngine(t, answer(tc.status, tc.reply))

			err := tc.invoke(t.Context(), client)

			if err == nil {
				t.Fatal("the call succeeded")
			}
			for _, secret := range []string{long, escaped, short, "sig=", "abc123"} {
				if strings.Contains(err.Error(), secret) {
					t.Errorf("error %q quotes %q", err, secret)
				}
			}
			if !strings.Contains(err.Error(), "https://cdn.example.com/blob done") {
				t.Errorf("error = %q, want the engine's message with the URL's query gone", err)
			}
		})
	}
}

func TestErrorsMaskValuesBeforeTrimmingTheMessage(t *testing.T) {
	const long, short, cut = "  padded-secret  ", " ab ", "token-value-123"
	cases := []struct {
		name, said, want string
	}{
		{"long at the start", long + "is bad", "[redacted]is bad"},
		{"long at the end", "bad" + long, "bad[redacted]"},
		{"short at the start", short + "is bad", "[redacted]is bad"},
		{"short at the end", "bad" + short, "bad[redacted]"},
		{"cut before a newline", "bad token-value-1\n", "bad"},
		{"space around the message", "  bad \n", "bad"},
		{"cut holding short values, no space after", "bad token-value-1", "bad"},
		{"cut holding short values, a space after", "bad token-value-1 ", "bad"},
		{"cut holding short values, a newline after", "bad token-value-1\n", "bad"},
		{"cut inside the trailing padding", "bad  padded-secret ", "bad"},
		{"cut inside the trailing padding, a newline after", "bad  padded-secret \n", "bad"},
		{"short before a cut", " ab token-value-1\n", "[redacted]"},
		{"short at the end, a newline after", "bad" + short + "\n", "bad[redacted]"},
		{"whole long holding short values", "bad " + cut + "\n", "bad [redacted]"},
		{"short prefix and suffix on their own", "tok 123", "[redacted] [redacted]"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			encoded, err := json.Marshal(map[string]string{"message": tc.said})
			if err != nil {
				t.Fatal(err)
			}
			client := fakeEngine(t, answer(500, string(encoded)))

			_, err = client.CreateContainer(t.Context(), docker.ContainerSpec{
				Name: "box", Image: "base", Env: []string{"A=" + long, "B=" + short, "C=" + cut, "D=tok", "E=val", "F=123"},
			})

			var failed *docker.Error
			if !errors.As(err, &failed) || failed.Message != tc.want {
				t.Errorf("message for %q = %v, want %q", tc.said, err, tc.want)
			}
		})
	}
}

func TestErrorsMaskValuesThatShareText(t *testing.T) {
	const quoted = `a"<b`
	cases := []struct {
		name   string
		values []string
		said   string
		want   string
	}{
		{"whole value starting a cut one", []string{"postgres", "postgres://u:fake-password@db/app"}, "bad postgres://u:fake-passw", "bad"},
		{"whole value inside a cut one", []string{"fake-pass", "user:fake-password@db"}, "bad user:fake-password@", "bad"},
		{"whole value ending a cut one", []string{"fake-pass", "user:fake-password@db"}, "bad user:fake-pass\n", "bad"},
		{"short value inside a cut one", []string{"2", "hunter2-secret"}, "bad hunter2-secr\n", "bad"},
		{"cut starting inside a whole value", []string{"abc-fake-one", "fake-one-two"}, "bad abc-fake-one-t", "bad [redacted]"},
		{"whole value that also starts a longer one", []string{"fake-one", "fake-one-two"}, "bad fake-one\n", "bad [redacted]"},
		{"longer value around a shorter one", []string{"one", "fake-one-two"}, "bad fake-one-two one", "bad [redacted] [redacted]"},
		{"values overlapping", []string{"fake-one", "one-two", "two-three"}, "bad fake-one-two-three end", "bad [redacted] end"},
		{"value overlapping itself", []string{"abab"}, "bad ababab end", "bad [redacted] end"},
		{"value found in the marker", []string{"fake-one", "red", "e"}, "bad fake-one", "bad [redacted]"},
		{"quote and angle bracket", []string{quoted}, `bad a"<b end`, "bad [redacted] end"},
		{"quote and angle bracket, escaped", []string{quoted}, `bad a\"<b end`, "bad [redacted] end"},
		{"quote and angle bracket, escaped for HTML", []string{quoted}, `bad a\"\u003cb end`, "bad [redacted] end"},
		{"cut inside an escape", []string{"fake<value"}, `bad fake\u00`, "bad"},
		{"byte that is not text", []string{"fake\xffvalue"}, "bad fake\ufffdvalue end", "bad [redacted] end"},
		{"value covering a query's question mark", []string{"example.com/blob?s"}, "bad https://example.com/blob?sig=abc123 end", "bad https://[redacted] end"},
		{"value with a space inside a query", []string{"fake one"}, "bad https://example.com/blob?a=fake one&sig=abc123 end", "bad https://example.com/blob end"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			encoded, err := json.Marshal(map[string]string{"message": tc.said})
			if err != nil {
				t.Fatal(err)
			}
			var env []string
			for _, value := range tc.values {
				env = append(env, "NAME="+value)
			}

			_, err = fakeEngine(t, answer(500, string(encoded))).CreateContainer(t.Context(), docker.ContainerSpec{Name: "box", Image: "base", Env: env})

			var failed *docker.Error
			if !errors.As(err, &failed) || failed.Message != tc.want {
				t.Errorf("message for %q = %v, want %q", tc.said, err, tc.want)
			}
		})
	}
}

func TestErrorsCapTheEnginesMessage(t *testing.T) {
	client := fakeEngine(t, answer(500, strings.Repeat("é", 1<<20)))

	err := client.StartContainer(t.Context(), "box")

	var failed *docker.Error
	if !errors.As(err, &failed) || len([]rune(failed.Message)) != 1000 {
		t.Errorf("message = %.100q, want 1000 runes", err)
	}
}

func TestLaterCallsAboutAContainerStillMaskItsEnvironmentValues(t *testing.T) {
	const secret = "token-value-123"
	id := strings.Repeat("c", 64)
	client := fakeEngine(t, func(w http.ResponseWriter, r *http.Request) {
		switch {
		case strings.HasSuffix(r.URL.Path, "/create"):
			_, _ = io.WriteString(w, `{"Id":"`+id+`"}`)
		case strings.HasSuffix(r.URL.Path, "/wait"):
			_, _ = io.WriteString(w, `{"StatusCode":1,"Error":{"Message":"bad env token-value-123"}}`)
		default:
			w.WriteHeader(http.StatusInternalServerError)
			_, _ = io.WriteString(w, `{"message":"bad env token-value-123"}`)
		}
	})
	ctx := t.Context()
	if _, err := client.CreateContainer(ctx, docker.ContainerSpec{Name: "box", Image: "base", Env: []string{"TOKEN=" + secret}}); err != nil {
		t.Fatalf("CreateContainer() failed: %v", err)
	}

	for _, container := range []string{"box", id} {
		for call, err := range map[string]error{
			"start":  client.StartContainer(ctx, container),
			"wait":   only(client.WaitContainer(ctx, container)),
			"attach": only(client.AttachContainer(ctx, container)),
		} {
			if err == nil || strings.Contains(err.Error(), secret) {
				t.Errorf("%s of %s = %v, want an error without the value", call, container, err)
			}
		}
	}
}

func TestRemovingOneContainerStillMasksAnothersEnvironmentValues(t *testing.T) {
	const secret = "token-value-123"
	ids := map[string]string{"a": strings.Repeat("a", 64), "b": strings.Repeat("b", 64)}
	client := fakeEngine(t, func(w http.ResponseWriter, r *http.Request) {
		switch {
		case strings.HasSuffix(r.URL.Path, "/create"):
			_, _ = io.WriteString(w, `{"Id":"`+ids[r.URL.Query().Get("name")]+`"}`)
		case r.Method == http.MethodDelete:
			w.WriteHeader(http.StatusNoContent)
		default:
			w.WriteHeader(http.StatusInternalServerError)
			_, _ = io.WriteString(w, `{"message":"bad env token-value-123"}`)
		}
	})
	ctx := t.Context()
	for name := range ids {
		if _, err := client.CreateContainer(ctx, docker.ContainerSpec{Name: name, Image: "base", Env: []string{"TOKEN=" + secret}}); err != nil {
			t.Fatalf("CreateContainer(%s) failed: %v", name, err)
		}
	}
	if err := client.RemoveContainer(ctx, "a"); err != nil {
		t.Fatalf("RemoveContainer(a) failed: %v", err)
	}

	for _, container := range []string{"b", ids["b"], ids["b"][:12], "another"} {
		if err := client.StartContainer(ctx, container); err == nil || strings.Contains(err.Error(), secret) {
			t.Errorf("StartContainer(%s) = %v, want an error without the value", container, err)
		}
	}
	if _, err := client.ListContainers(ctx, mine); err == nil || strings.Contains(err.Error(), secret) {
		t.Errorf("ListContainers() = %v, want an error without the value", err)
	}
}

func TestACreateTheEngineRefusedIsNotRemembered(t *testing.T) {
	client := fakeEngine(t, answer(http.StatusConflict, `{"message":"the name token-value-123 is taken"}`))
	ctx := t.Context()

	_, err := client.CreateContainer(ctx, docker.ContainerSpec{Name: "a", Image: "base", Env: []string{"TOKEN=token-value-123"}})
	if err == nil || strings.Contains(err.Error(), "token-value-123") {
		t.Errorf("CreateContainer() = %v, want an error without the value", err)
	}

	if err := client.StartContainer(ctx, "a"); err == nil || !strings.Contains(err.Error(), "token-value-123") {
		t.Errorf("StartContainer() = %v, want the message as the engine wrote it", err)
	}
}

func TestErrorsDropTheQueryOfAnyURLOrPath(t *testing.T) {
	cases := []struct {
		said, want string
	}{
		{`Head "/v2/r/blobs?sig=abc": denied`, `Head "/v2/r/blobs": denied`},
		{"git://h/r?token=abc", "git://h/r"},
		{"HTTPS://h/x?sig=abc&a=1 failed", "HTTPS://h/x failed"},
		{"Https://h?sig", "Https://h"},
		{"get v2/r/blobs?abc123: no", "get v2/r/blobs no"},
		{"cdn.example.com?X-Amz-Signature=abc", "cdn.example.com"},
		{"unknown instruction: FORM (did you mean FROM?)", "unknown instruction: FORM (did you mean FROM?)"},
		{"is it under /srv/app? check", "is it under /srv/app? check"},
		{"(did you mean a/b?)", "(did you mean a/b?)"},
		{"why? because", "why? because"},
	}
	for _, tc := range cases {
		encoded, err := json.Marshal(map[string]string{"message": tc.said})
		if err != nil {
			t.Fatal(err)
		}

		err = fakeEngine(t, answer(500, string(encoded))).StartContainer(t.Context(), "box")

		var failed *docker.Error
		if !errors.As(err, &failed) || failed.Message != tc.want {
			t.Errorf("message for %q = %v, want %q", tc.said, err, tc.want)
		}
	}
}
