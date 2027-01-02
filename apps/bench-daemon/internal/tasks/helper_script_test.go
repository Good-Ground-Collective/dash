package tasks_test

import (
	"bufio"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/atomicfile"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const (
	// scripted is the runner behaviour that prints the lines the test gives it.
	scripted         = "scripted"
	scriptStepPrefix = "step-"

	doneLine = `{"type":"result","outcome":"done","sessionId":"session-1","answer":"ok","errors":[],"durationMs":10}`
)

func stepFile(taskID string, step int) string {
	return fmt.Sprintf("%s%s-%d", scriptStepPrefix, taskID, step)
}

// runScripted prints each step the test writes, in order, and ends after a step
// that holds a result, or when its input closes.
func runScripted(stdin *bufio.Reader, out, taskID string) int {
	go func() {
		_, _ = io.Copy(io.Discard, stdin)
		os.Exit(2)
	}()

	for step := 1; ; {
		content, err := os.ReadFile(filepath.Join(out, stepFile(taskID, step)))
		if err != nil {
			time.Sleep(5 * time.Millisecond)
			continue
		}
		line(string(content))
		if strings.Contains(string(content), `"type":"result"`) {
			return 0
		}
		step++
	}
}

// script is a running chat whose runner prints what the test says.
type script struct {
	t     *testing.T
	b     *bench
	chat  string
	steps int
	texts int
}

func startScript(t *testing.T, b *bench) *script {
	t.Helper()
	return &script{t: t, b: b, chat: startedChat(t, b, "Hello?")}
}

func (s *script) prints(lines ...string) {
	s.t.Helper()

	s.steps++
	path := filepath.Join(s.b.out, stepFile(s.chat, s.steps))
	if err := atomicfile.Write(path, []byte(strings.Join(lines, "\n")), 0o600); err != nil {
		s.t.Fatal(err)
	}
}

// printsAndIsRead prints the lines and waits until the daemon has read them all,
// which a line of text after them reaching the transcript shows.
func (s *script) printsAndIsRead(lines ...string) {
	s.t.Helper()

	s.texts++
	s.prints(append(lines, `{"type":"text","text":"read"}`)...)
	waitForTranscript(s.t, s.b, s.chat, s.texts)
}

// ends finishes the chat and waits for its result, by which time the relay has
// sent all it is going to.
func (s *script) ends() {
	s.t.Helper()

	s.prints(doneLine)
	if got := s.b.waitForResult().Payload; got.Outcome != standards.TaskResultV1PayloadOutcomeDone {
		s.t.Fatalf("result = %q %+v, want done", got.Outcome, got.Failure)
	}
}
