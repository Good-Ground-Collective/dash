package command_test

import (
	"context"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dashtest"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/runstate"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const (
	readyLine  = `echo '{"type":"ready","protocol":1,"runnerVersion":"test","sdkVersion":"test"}'`
	doneScript = "read -r start\n" + readyLine + "\n" + `echo '{"type":"result","outcome":"done","answer":"ok","errors":[],"durationMs":1}'` + "\n"
)

const waitingScript = `read -r start
` + readyLine + `
: > "$MARKER/started"
while read -r line; do
  case "$line" in
    *'"cancel"'*)
      echo "$line" > "$MARKER/cancel"
      echo '{"type":"result","outcome":"cancelled","errors":[],"durationMs":1}'
      exit 3
      ;;
  esac
done
`

const chattingScript = `read -r start
` + readyLine + `
echo '{"type":"messages.wanted","mode":"idle"}'
: > "$MARKER/started"
while read -r line; do
  case "$line" in
    *'"type":"message"'*)
      id=$(printf '%s' "$line" | sed 's/.*"id":"\([^"]*\)".*/\1/')
      echo '{"type":"message.ack","id":"'"$id"'"}'
      echo '{"type":"text.delta","text":"Sure"}'
      sleep 0.1
      echo '{"type":"text","text":"Sure thing."}'
      ;;
    *'"cancel"'*)
      echo '{"type":"result","outcome":"cancelled","errors":[],"durationMs":1}'
      exit 3
      ;;
  esac
done
`

type shellRunner struct{ script string }

func (r shellRunner) Command(context.Context) (string, string, error) {
	return "/bin/sh", r.script, nil
}

type fixedEnvironment struct{ agenticStateDir string }

func (e fixedEnvironment) Environment(context.Context) (tasks.Environment, error) {
	return tasks.Environment{ClaudePath: "/tools/claude", AgenticStateDir: e.agenticStateDir}, nil
}

// taskBench is what a bench needs to run tasks with a shell script as the
// runner: the script's marker folder, and the task folders' root.
type taskBench struct {
	marker string
	root   string
}

func newTaskBench(t *testing.T, script string) (*tasks.Supervisor, taskBench) {
	t.Helper()

	base := t.TempDir()
	scriptPath := filepath.Join(base, "runner.sh")
	if err := os.WriteFile(scriptPath, []byte(script), 0o600); err != nil {
		t.Fatal(err)
	}
	where := taskBench{marker: filepath.Join(base, "marker"), root: filepath.Join(base, "tasks")}
	for _, dir := range []string{where.marker, where.root} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
	}

	template := &tasks.Supervisor{
		Runner:      shellRunner{script: scriptPath},
		Env:         fixedEnvironment{agenticStateDir: taskStateRoot(t, base)},
		Workspaces:  &tasks.TempWorkspaces{Root: where.root},
		States:      &runstate.Store{Dir: filepath.Join(base, "runs")},
		Environ:     func() []string { return append(os.Environ(), "MARKER="+where.marker) },
		PollEvery:   5 * time.Millisecond,
		LeaseEvery:  10 * time.Millisecond,
		CancelGrace: 50 * time.Millisecond,
		ResultRetry: 5 * time.Millisecond,
		RefusedPoll: time.Hour,
	}
	return template, where
}

// taskStateRoot is the folder under base that holds the runs' folders. The
// state folder in it cannot be listed, so it is made listable again when the
// test ends, so that base can be deleted.
func taskStateRoot(t *testing.T, base string) string {
	t.Helper()

	root := filepath.Join(base, "mailbox")
	t.Cleanup(func() {
		if err := os.Chmod(filepath.Join(root, ".tasks"), 0o700); err != nil && !errors.Is(err, fs.ErrNotExist) {
			t.Errorf("restore the task state folder: %v", err)
		}
	})
	return root
}

func (w taskBench) read(t *testing.T, name string) string {
	t.Helper()

	var content []byte
	waitFor(t, name, func() bool {
		var err error
		content, err = os.ReadFile(filepath.Join(w.marker, name))
		return err == nil
	})
	return string(content)
}

func taskResults(t *testing.T, server *dashtest.Server) []standards.TaskResultV1 {
	t.Helper()

	var results []standards.TaskResultV1
	for _, raw := range server.TaskResults() {
		var result standards.TaskResultV1
		if err := result.UnmarshalJSON(raw); err != nil {
			t.Fatalf("task result %s is not valid: %v", raw, err)
		}
		results = append(results, result)
	}
	return results
}

func TestServeRunsTheTasksDashQueues(t *testing.T) {
	s := serveBench(t, dashtest.Options{})
	template, _ := newTaskBench(t, doneScript)
	s.daemon.Tasks = template
	taskID := s.server.QueueTask("Why is the sky blue?")

	s.start(t)
	waitFor(t, "a task result", func() bool { return len(s.server.TaskResults()) > 0 })
	s.stop()

	got := taskResults(t, s.server)[0].Payload
	if got.TaskID != taskID || got.Outcome != standards.TaskResultV1PayloadOutcomeDone || got.Answer == nil || *got.Answer != "ok" {
		t.Errorf("result = task %q %q answer %v, want task %s done with answer ok", got.TaskID, got.Outcome, got.Answer, taskID)
	}
}

func TestServeRelaysAChatsMessagesAndTextThroughTheBenchLink(t *testing.T) {
	s := serveBench(t, dashtest.Options{})
	template, where := newTaskBench(t, chattingScript)
	template.MessagePoll = 10 * time.Millisecond
	s.daemon.Tasks = template
	chat := s.server.QueueChat("Hello?")

	s.start(t)
	where.read(t, "started")
	message := s.server.SendChatMessage(chat, "Can you help?")
	waitFor(t, "the chat's text and acknowledgement", func() bool {
		return len(s.server.ChatTranscript(chat)) == 1 && len(s.server.AckedChatMessages(chat)) == 1 && len(s.server.ChatDeltas(chat)) > 0
	})
	s.stop()

	if got := s.server.ChatTranscript(chat)[0]; got.Role != "agent" || got.Text != "Sure thing." || got.Seq != 1 {
		t.Errorf("transcript line = %+v, want the agent's finished text as line 1", got)
	}
	if got := s.server.AckedChatMessages(chat); len(got) != 1 || got[0] != message {
		t.Errorf("acknowledged messages = %v, want [%s]", got, message)
	}
	if got := strings.Join(s.server.ChatDeltas(chat), ""); got != "Sure" {
		t.Errorf("streamed text = %q, want Sure", got)
	}
}

func TestServeRunsNoTasksWithoutATasksTemplate(t *testing.T) {
	s := serveBench(t, dashtest.Options{})
	s.server.QueueTask("Is anyone there?")
	out := &lockedBuffer{}
	s.daemon.Out = out

	s.start(t)
	waitFor(t, "the daemon to connect", func() bool { return strings.Contains(out.String(), "Connected to") })
	s.stop()

	if results := s.server.TaskResults(); len(results) != 0 {
		t.Errorf("reported %d task results, want 0 for a daemon with no tasks", len(results))
	}
}

func TestServeStopCancelsRunningTasksWithShutdownAndWaitsForThem(t *testing.T) {
	s := serveBench(t, dashtest.Options{})
	template, where := newTaskBench(t, waitingScript)
	s.daemon.Tasks = template
	s.server.QueueTask("Take your time.")

	s.start(t)
	where.read(t, "started")
	s.stop()

	if got := where.read(t, "cancel"); !strings.Contains(got, `"reason":"shutdown"`) {
		t.Errorf("cancel line = %q, want reason shutdown", got)
	}
	if left, err := os.ReadDir(where.root); err != nil || len(left) != 0 {
		t.Errorf("task folders after the stop = %v, %v, want none", left, err)
	}
}

func TestServeKeepsAskingForNothingWhenDashRefusesTasks(t *testing.T) {
	s := serveBench(t, dashtest.Options{})
	template, where := newTaskBench(t, doneScript)
	s.daemon.Tasks = template
	out := &lockedBuffer{}
	s.daemon.Out = out
	s.server.RefuseTasks(true)
	s.server.QueueTask("May I?")

	s.start(t)
	waitFor(t, "the refusal to be noted", func() bool { return strings.Contains(out.String(), "Dash does not let this bench run tasks") })
	s.stop()

	if results := s.server.TaskResults(); len(results) != 0 {
		t.Errorf("reported %d task results, want 0 for a bench Dash refuses", len(results))
	}
	if left, err := os.ReadDir(where.root); err != nil || len(left) != 0 {
		t.Errorf("task folders = %v, %v, want none", left, err)
	}
}

func serviceTaskBench(t *testing.T, restartWait time.Duration) (bench, *dashtest.Server, taskBench, *lockedBuffer) {
	t.Helper()

	b, _, server := daemonUpdateBench(t, "0.1.0", map[string]string{"BENCH_DAEMON_SERVICE": "1"})
	template, where := newTaskBench(t, waitingScript)
	b.daemon.Tasks = template
	b.daemon.RestartWait = restartWait
	out := &lockedBuffer{}
	b.daemon.Out = out
	return b, server, where, out
}

func TestRunWaitsForARunningTaskBeforeItRestartsForAHarnessUpdate(t *testing.T) {
	b, server, where, out := serviceTaskBench(t, time.Hour)
	taskID := server.QueueTask("Take your time.")
	ctx, cancel := context.WithTimeout(t.Context(), 30*time.Second)
	defer cancel()
	done := make(chan error, 1)
	go func() { done <- b.daemon.Execute(ctx, []string{"run"}) }()
	where.read(t, "started")

	server.QueueUpdate("bench-daemon")
	waitFor(t, "the restart to wait", func() bool { return strings.Contains(out.String(), "(slots held: 1)") })
	select {
	case err := <-done:
		t.Fatalf("run returned %v while a task was running, want it to wait", err)
	default:
	}
	server.RequestTaskCancel(taskID)

	if err := <-done; err != nil {
		t.Fatalf("run failed: %v", err)
	}
	if ctx.Err() != nil {
		t.Fatal("run kept going until the test timed out, want it to restart once the task ended")
	}
	results := taskResults(t, server)
	if len(results) != 1 || results[0].Payload.Outcome != standards.TaskResultV1PayloadOutcomeCancelled {
		t.Errorf("task results = %+v, want the task reported cancelled before the restart", results)
	}
	if got := firstResult(t, server).Payload; got.Outcome != "updated" {
		t.Errorf("update result = %+v, want updated", got)
	}
}

func TestRunRestartsAfterTheLongestWaitWhenATaskKeepsRunning(t *testing.T) {
	b, server, where, out := serviceTaskBench(t, 30*time.Millisecond)
	server.QueueTask("Take far too long.")
	ctx, cancel := context.WithTimeout(t.Context(), 30*time.Second)
	defer cancel()
	done := make(chan error, 1)
	go func() { done <- b.daemon.Execute(ctx, []string{"run"}) }()
	where.read(t, "started")

	server.QueueUpdate("bench-daemon")

	if err := <-done; err != nil {
		t.Fatalf("run failed: %v", err)
	}
	if ctx.Err() != nil {
		t.Fatal("run kept going until the test timed out, want it to restart after the longest wait")
	}
	if got := out.String(); !strings.Contains(got, "restarting anyway") {
		t.Errorf("output = %q, want a line saying it restarted with a task still running", got)
	}
	if got := where.read(t, "cancel"); !strings.Contains(got, `"reason":"shutdown"`) {
		t.Errorf("cancel line = %q, want the task stopped with reason shutdown", got)
	}
}
