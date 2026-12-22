package tasks_test

import (
	"bufio"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"
	"time"
)

const (
	helperVariable = "BENCH_TASKS_HELPER"
	outputVariable = "BENCH_TASKS_OUT"
	launchPrefix   = "launch-"
	readyFile      = "ready.txt"
)

// runHelper is the fake runner: the test binary started again with the name of
// a scripted behaviour as its script argument. It answers the exit status. The
// deaf behaviour never reads stdin, so a start line longer than the pipe can
// hold cannot be written to it.
func runHelper(behaviour string) int {
	if behaviour == "sleep" {
		time.Sleep(time.Hour)
		return 0
	}

	if behaviour == "ignore-term" {
		signal.Ignore(syscall.SIGTERM)
		keep(os.Getenv(outputVariable), readyFile, "")
		time.Sleep(time.Hour)
		return 0
	}
	if behaviour == "leave-group" {
		return leaveGroupBehind(os.Getenv(outputVariable))
	}

	out := os.Getenv(outputVariable)
	keep(out, launchPrefix+fmt.Sprint(os.Getpid())+".txt", "")
	taskID := os.Getenv("DASH_TASK_ID")
	if behaviour == "deaf" {
		keep(out, "pid-"+taskID+".txt", fmt.Sprint(os.Getpid()))
		time.Sleep(time.Hour)
		return 0
	}
	stdin := bufio.NewReader(os.Stdin)

	start, err := stdin.ReadString('\n')
	if err != nil {
		return 2
	}
	keep(out, "start-"+taskID+".json", start)
	cwd, err := os.Getwd()
	if err != nil {
		return 2
	}
	environment, err := json.Marshal(map[string]string{
		"cwd":               cwd,
		"PATH":              os.Getenv("PATH"),
		"AGENTIC_STATE_DIR": os.Getenv("AGENTIC_STATE_DIR"),
		"DASH_STATE_DIR":    os.Getenv("DASH_STATE_DIR"),
		"DASH_TASK_ID":      taskID,
		"DASH_CLAUDE_PATH":  os.Getenv("DASH_CLAUDE_PATH"),
		"INHERITED":         os.Getenv("INHERITED"),
	})
	if err != nil {
		return 2
	}
	keep(out, "env-"+taskID+".json", string(environment))

	line(`{"type":"ready","protocol":1,"runnerVersion":"test","sdkVersion":"test"}`)
	line(`{"type":"future.thing","anything":true}`)

	switch behaviour {
	case "done":
		line(`{"type":"session","sessionId":"session-1","model":"m","pluginErrors":[]}`)
		line(`{"type":"artifact","artifactId":"artifact-1","version":3,"verdict":"accepted"}`)
		line(`{"type":"result","outcome":"done","sessionId":"session-1","answer":"Because.","artifactId":"artifact-1","version":3,"errors":[],"costUsd":0.25,"numTurns":4,"durationMs":10}`)
	case "permission":
		line(`{"type":"session","sessionId":"session-1","model":"m","pluginErrors":[]}`)
		line(`{"type":"permission.waiting","questionId":"question-1","toolName":"Bash","expiresAt":"2026-12-01T09:15:00Z"}`)
		line(`{"type":"permission.settled","questionId":"question-1","decision":"allow"}`)
		line(`{"type":"result","outcome":"done","answer":"ok","errors":[],"durationMs":10}`)
	case "waiting-for-cancel":
		line(`{"type":"session","sessionId":"session-1","model":"m","pluginErrors":[]}`)
		line(`{"type":"permission.waiting","questionId":"question-1","toolName":"Bash","expiresAt":"2026-12-01T09:15:00Z"}`)
		return waitForCancel(stdin, out, taskID)
	case "failed":
		line(`{"type":"result","outcome":"failed","failureCode":"plugin_error","errors":["plugin broken-one failed to load"],"durationMs":10}`)
		return 1
	case "failed-without-code":
		line(`{"type":"result","outcome":"failed","errors":["something odd"],"durationMs":10}`)
		return 1
	case "timed-out":
		line(`{"type":"result","outcome":"timed_out","errors":["too slow"],"durationMs":10}`)
		return 3
	case "no-result":
		_, _ = fmt.Fprintln(os.Stderr, "the runner fell over, api_key=hunter2hunter2")
		return 1
	case "wait-for-cancel":
		return waitForCancel(stdin, out, taskID)
	case "stubborn":
		return stayWithGrandchild(out, taskID)
	}
	return 0
}

func waitForCancel(stdin *bufio.Reader, out, taskID string) int {
	for {
		received, err := stdin.ReadString('\n')
		if err != nil {
			return 2
		}
		if strings.Contains(received, `"cancel"`) {
			keep(out, "cancel-"+taskID+".json", received)
			line(`{"type":"result","outcome":"cancelled","errors":[],"durationMs":10}`)
			return 3
		}
	}
}

// stayWithGrandchild starts a process of its own, then ignores every cancel.
func stayWithGrandchild(out, taskID string) int {
	grandchild := exec.Command(os.Args[0], "sleep")
	if err := grandchild.Start(); err != nil {
		return 2
	}
	keep(out, "grandchild-"+taskID+".pid", fmt.Sprint(grandchild.Process.Pid))
	time.Sleep(time.Hour)
	return 0
}

// leaveGroupBehind starts a process in the group it leads, then ends, so the
// group stays after the process that led it is gone.
func leaveGroupBehind(out string) int {
	grandchild := exec.Command(os.Args[0], "sleep")
	if err := grandchild.Start(); err != nil {
		return 2
	}
	keep(out, readyFile, "")
	return 0
}

func line(text string) { _, _ = fmt.Println(text) }

// keep writes what the runner saw for the test to read, and ends the runner
// when it cannot.
func keep(dir, name, content string) {
	if dir == "" {
		return
	}
	if err := os.WriteFile(filepath.Join(dir, name), []byte(content), 0o600); err != nil {
		_, _ = fmt.Fprintln(os.Stderr, err)
		os.Exit(2)
	}
}
