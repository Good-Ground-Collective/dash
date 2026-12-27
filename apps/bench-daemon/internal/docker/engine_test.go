package docker_test

import (
	"bytes"
	"context"
	"crypto/rand"
	"errors"
	"io"
	"os"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
)

// TestRoundTripAgainstTheMachinesEngine runs only when DASH_TEST_DOCKER is 1.
// It pulls, builds and prunes nothing, and removes what it creates.
func TestRoundTripAgainstTheMachinesEngine(t *testing.T) {
	if os.Getenv("DASH_TEST_DOCKER") != "1" {
		t.Skip("set DASH_TEST_DOCKER=1 to use the engine on this machine")
	}
	home, err := os.UserHomeDir()
	if err != nil {
		t.Fatal(err)
	}
	client := docker.New(docker.Sockets{Env: os.Getenv, Home: home, System: docker.SystemSocket})
	ctx, cancel := context.WithTimeout(t.Context(), 2*time.Minute)
	defer cancel()

	version, err := client.Version(ctx)
	if err != nil || version.CheckAPI() != nil {
		t.Fatalf("Version() = %+v, %v", version, err)
	}
	image := presentImage(ctx, t, client)

	suffix := strings.ToLower(rand.Text()[:10])
	name := "dash-1034-1491-" + suffix
	labels := map[string]string{"dash.test": "1034-1491", "dash.test-run": suffix}

	removed(t, func(ctx context.Context) error { return client.RemoveNetwork(ctx, name) })
	if _, err := client.CreateNetwork(ctx, docker.NetworkSpec{Name: name, Labels: labels}); err != nil {
		t.Fatalf("CreateNetwork() failed: %v", err)
	}
	removed(t, func(ctx context.Context) error { return client.RemoveVolume(ctx, name) })
	if err := client.CreateVolume(ctx, docker.VolumeSpec{Name: name, Labels: labels}); err != nil {
		t.Fatalf("CreateVolume() failed: %v", err)
	}
	spec := docker.ContainerSpec{
		Image: image, Entrypoint: []string{"/bin/sh", "-c"}, Labels: labels, Network: name, Aliases: []string{"box"},
		Mounts: []docker.Mount{{Type: docker.VolumeMount, Source: name, Target: "/dash"}},
		Limits: docker.Limits{NanoCPUs: 1e9, MemoryBytes: 128 << 20, PIDs: 64},
	}

	talker := spec
	talker.Name, talker.OpenStdin = name+"-talker", true
	talker.Command = []string{`read line; echo "out:$line"; echo err >&2; cat >/dev/null; exit 7`}
	roundTripInput(ctx, t, client, talker)

	sleeper := spec
	sleeper.Name = name + "-sleeper"
	sleeper.Command = []string{"sleep 600"}
	sleeper.Health = &docker.HealthCheck{Test: []string{"CMD-SHELL", "exit 0"}, Interval: 200 * time.Millisecond}
	removed(t, func(ctx context.Context) error { return client.RemoveContainer(ctx, sleeper.Name) })
	created, err := client.CreateContainer(ctx, sleeper)
	if err != nil {
		t.Fatalf("CreateContainer() failed: %v", err)
	}
	for range 2 {
		if err := client.StartContainer(ctx, created.ID); err != nil {
			t.Fatalf("StartContainer() failed: %v", err)
		}
	}
	for {
		state, err := client.InspectContainer(ctx, created.ID)
		if err != nil {
			t.Fatalf("InspectContainer() failed: %v", err)
		}
		if state.Health == "healthy" && state.Running {
			break
		}
		time.Sleep(50 * time.Millisecond)
	}

	listed, err := client.ListContainers(ctx, labels)
	if err != nil || len(listed) != 2 {
		t.Errorf("ListContainers() = %+v, %v; want the running and the stopped container", listed, err)
	}
	networks, err := client.ListNetworks(ctx, labels)
	if err != nil || !slices.ContainsFunc(networks, func(n docker.Network) bool { return n.Name == name }) {
		t.Errorf("ListNetworks() = %+v, %v; want %s", networks, err, name)
	}
	if err := client.KillContainer(ctx, created.ID); err != nil {
		t.Fatalf("KillContainer() failed: %v", err)
	}
	if code, err := client.WaitContainer(ctx, created.ID); err != nil || code != 137 {
		t.Errorf("WaitContainer() after the kill = %d, %v; want 137", code, err)
	}
	if err := client.KillContainer(ctx, created.ID); !errors.Is(err, docker.ErrConflict) {
		t.Errorf("KillContainer() of a stopped container = %v, want ErrConflict", err)
	}
	if err := client.RemoveContainer(ctx, created.ID); err != nil {
		t.Errorf("RemoveContainer() failed: %v", err)
	}
	if _, err := client.InspectContainer(ctx, created.ID); !errors.Is(err, docker.ErrNotFound) {
		t.Errorf("InspectContainer() of a removed container = %v, want ErrNotFound", err)
	}
}

func roundTripInput(ctx context.Context, t *testing.T, client *docker.Client, spec docker.ContainerSpec) {
	t.Helper()

	removed(t, func(ctx context.Context) error { return client.RemoveContainer(ctx, spec.Name) })
	created, err := client.CreateContainer(ctx, spec)
	if err != nil {
		t.Fatalf("CreateContainer() failed: %v", err)
	}
	stream, err := client.AttachContainer(ctx, created.ID)
	if err != nil {
		t.Fatalf("AttachContainer() failed: %v", err)
	}
	t.Cleanup(func() { _ = stream.Close() })
	if err := client.StartContainer(ctx, created.ID); err != nil {
		t.Fatalf("StartContainer() failed: %v", err)
	}
	if _, err := io.WriteString(stream, "hello\n"); err != nil {
		t.Fatalf("Write() failed: %v", err)
	}
	if err := stream.CloseStdin(); err != nil {
		t.Fatalf("CloseStdin() failed: %v", err)
	}
	var stdout, stderr bytes.Buffer
	if err := stream.CopyOutput(&stdout, &stderr); err != nil {
		t.Fatalf("CopyOutput() failed: %v", err)
	}
	if stdout.String() != "out:hello\n" || stderr.String() != "err\n" {
		t.Errorf("output = %q and %q, want %q and %q", stdout.String(), stderr.String(), "out:hello\n", "err\n")
	}
	if code, err := client.WaitContainer(ctx, created.ID); err != nil || code != 7 {
		t.Errorf("WaitContainer() = %d, %v; want 7", code, err)
	}
}

// presentImage is a small image already on this machine.
func presentImage(ctx context.Context, t *testing.T, client *docker.Client) string {
	t.Helper()

	for _, ref := range []string{"node:24-alpine", "postgres:18-alpine"} {
		_, err := client.InspectImage(ctx, ref)
		if err == nil {
			return ref
		}
		if !errors.Is(err, docker.ErrNotFound) {
			t.Fatalf("InspectImage(%s) failed: %v", ref, err)
		}
	}
	t.Skip("neither node:24-alpine nor postgres:18-alpine is on this machine")
	return ""
}

// removed runs remove when the test ends, where an object already gone is fine.
func removed(t *testing.T, remove func(context.Context) error) {
	t.Helper()

	t.Cleanup(func() {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		if err := remove(ctx); err != nil && !errors.Is(err, docker.ErrNotFound) {
			t.Errorf("clean up: %v", err)
		}
	})
}
