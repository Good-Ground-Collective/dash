package tasks_test

import (
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/harness"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const boxImageDockerfile = "FROM node:24-alpine\nRUN apk add --no-cache git nftables && mkdir -p /opt/dash/home /opt/dash/pnpm-store && chmod 1777 /opt/dash/home /opt/dash/pnpm-store\n"

func TestABoxedChatAgainstARealEngine(t *testing.T) {
	engine, image := testImage(t, "boxrun", boxImageDockerfile)
	b := newBench(t, "done")
	script, err := filepath.Abs(filepath.Join("testdata", "stand-in-runner.mjs"))
	if err != nil {
		t.Fatal(err)
	}
	// The runner's folder is mounted whole, so the script gets one of its own.
	runner := filepath.Join(t.TempDir(), "runner.mjs")
	source, err := os.ReadFile(script)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(runner, source, 0o600); err != nil {
		t.Fatal(err)
	}

	workspaces := tasks.NewGitWorkspaces(t.TempDir(), t.TempDir(), harness.ExecRunner{Path: os.Getenv("PATH")})
	builder := &sandbox.Builder{
		Engine:           engine,
		Records:          workspaces,
		Caps:             func() (sandbox.Caps, error) { return sandbox.Caps{CPUs: 1, MemoryBytes: 512 << 20, PIDs: 256}, nil },
		Version:          "dev",
		DevelopmentImage: image,
	}
	workspaces.Boxes = builder
	b.supervisor.Workspaces, b.supervisor.Stacks = workspaces, builder
	b.supervisor.Boxing = &tasks.Boxing{OS: "linux", StateDir: t.TempDir(), Workspaces: workspaces, Runner: fixedScript(runner), Images: builder}
	b.supervisor.TokenCheckEvery = 50 * time.Millisecond

	first := personalCredentials()
	first.GitHub = &dash.GitHubCredential{Token: "fake-first-github-value", Login: "octocat", ExpiresAt: time.Now().Add(time.Minute)}
	id := b.server.QueuePersonalTask("Work in a box", "chat", first)

	b.start()
	held := func(name string, path func() string) string {
		t.Helper()
		var content []byte
		waitLong(t, name, func() bool {
			content, err = os.ReadFile(path())
			return err == nil && len(content) > 0
		})
		return string(content)
	}
	roots := func() (mailbox, hooks string) {
		state, _, err := b.supervisor.States.State(id)
		if err != nil {
			return "", ""
		}
		return state.MailboxRoot(), state.HooksRoot()
	}
	inMailbox := func(name string) func() string {
		return func() string { mailbox, _ := roots(); return filepath.Join(mailbox, name) }
	}

	if got := held("the heartbeat", func() string { _, hooks := roots(); return filepath.Join(hooks, "heartbeat-seen") }); got != id {
		t.Errorf("heartbeat = %q, want %q", got, id)
	}
	held("the question", inMailbox("question-seen"))
	probes := forbiddenPaths(t, b, workspaces.Root)
	listed, err := json.Marshal(probes)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(inMailbox("probes.json")(), listed, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(inMailbox("answer-given")(), []byte("the second"), 0o600); err != nil {
		t.Fatal(err)
	}
	held("the token read", inMailbox("token-read"))
	b.server.RotateRunCredentials(id, nextPersonalCredentials(time.Now().Add(time.Hour)))
	b.server.SendChatMessage(id, "hello")

	var got standards.TaskResultV1Payload
	waitLong(t, "the result", func() bool { return len(b.server.TaskResults()) > 0 })
	got = b.results()[0].Payload

	if got.Outcome != standards.TaskResultV1PayloadOutcomeDone || got.Answer == nil {
		t.Fatalf("result = %s %+v, want done", got.Outcome, got.Failure)
	}
	var seen struct {
		CWD    string   `json:"cwd"`
		UID    int      `json:"uid"`
		Answer string   `json:"answer"`
		Names  []string `json:"names"`

		Probed  int      `json:"probed"`
		Reached []string `json:"reached"`
	}
	if err := json.Unmarshal([]byte(*got.Answer), &seen); err != nil {
		t.Fatal(err)
	}
	if seen.CWD != sandbox.TaskMount || seen.UID != os.Getuid() || seen.Answer != "the second" {
		t.Errorf("the runner saw %+v", seen)
	}
	if seen.Probed != len(probes) || len(seen.Reached) != 0 {
		t.Errorf("the box probed %d of %d paths and reached %v, want none", seen.Probed, len(probes), seen.Reached)
	}
	for _, name := range seen.Names {
		if name == "INHERITED" || strings.HasPrefix(name, "BENCH_TASKS") {
			t.Errorf("the runner inherited %s from the daemon", name)
		}
	}
	if got.ArtifactID == nil || *got.ArtifactID != "artifact-1" {
		t.Errorf("artifact = %v, want artifact-1", got.ArtifactID)
	}
	if acked := b.server.AckedChatMessages(id); len(acked) != 1 {
		t.Errorf("acknowledged %v, want the one message", acked)
	}
	transcript := b.server.ChatTranscript(id)
	raw, err := json.Marshal(transcript)
	if err != nil || !slices.ContainsFunc([]string{"you said hello"}, func(said string) bool { return strings.Contains(string(raw), said) }) {
		t.Errorf("transcript = %s (%v), want the reply", raw, err)
	}
	waitLong(t, "no container or network left", func() bool { return len(engine.left(t)) == 0 && len(engine.networksLeft(t)) == 0 })
}

// forbiddenPaths answers the paths a box must not reach: files made up to stand for
// the bench user's home, keys and logins and for another run's folders and
// token, and the sockets of a container engine.
func forbiddenPaths(t *testing.T, b *bench, workspaces string) []string {
	t.Helper()

	home := t.TempDir()
	other, err := b.supervisor.States.OpenBoxed("task-other")
	if err != nil {
		t.Fatal(err)
	}
	paths := []string{
		filepath.Join(home, ".ssh", "id_ed25519"),
		filepath.Join(home, ".config", "gh", "hosts.yml"),
		filepath.Join(home, ".claude.json"),
		filepath.Join(other.MailboxRoot(), "planted"),
		filepath.Join(other.HooksRoot(), "planted"),
		filepath.Join(b.agentic, ".tasks", "task-other", "github-token"),
		filepath.Join(tasks.BoxedTokenFolders(b.supervisor.Boxing.StateDir), "task-other", "github-token"),
		filepath.Join(workspaces, "task-other", "planted"),
	}
	for _, path := range paths {
		if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte("planted"), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	return append(paths, "/var/run/docker.sock", "/run/docker.sock")
}

// waitLong is waitFor for what a real engine does.
func waitLong(t *testing.T, what string, condition func() bool) {
	t.Helper()

	deadline := time.Now().Add(3 * time.Minute)
	for !condition() {
		if time.Now().After(deadline) {
			t.Fatalf("timed out waiting for %s", what)
		}
		time.Sleep(20 * time.Millisecond)
	}
}
