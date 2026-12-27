package tasks_test

import (
	"bufio"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// awaitCancel reads lines until the cancel line, keeps it, and keeps whether
// the run still had a token file when it came.
func awaitCancel(stdin *bufio.Reader, out, taskID string) bool {
	for {
		received, err := stdin.ReadString('\n')
		if err != nil {
			return false
		}
		if !strings.Contains(received, `"cancel"`) {
			continue
		}
		token := "no token"
		if _, err := os.Stat(os.Getenv("FLIGHT_RULES_GITHUB_APP_TOKEN_FILE")); err == nil {
			token = "token"
		}
		keep(out, "token-at-cancel-"+taskID+".txt", token)
		keep(out, "cancel-"+taskID+".json", received)
		return true
	}
}

// revokedThenIdle works until it is cancelled in its first life, and goes idle
// at once in every later one.
func revokedThenIdle(stdin *bufio.Reader, out, taskID string) int {
	life := countLives(out, taskID) + 1
	keep(out, fmt.Sprintf("life-%s-%d", taskID, life), "")
	if life > 1 {
		line(`{"type":"idle","sessionId":"session-1","costUsd":0.75,"numTurns":2}`)
		return 0
	}
	line(`{"type":"session","sessionId":"session-1","model":"m","pluginErrors":[]}`)
	if !awaitCancel(stdin, out, taskID) {
		return 2
	}
	line(`{"type":"result","outcome":"cancelled","sessionId":"session-1","errors":[],"costUsd":0.5,"numTurns":3,"durationMs":10}`)
	return 3
}

// idleLineThenWait says it is idle and stays until it is cancelled. The
// permission line after the idle line lets a test see that both were read.
func idleLineThenWait(stdin *bufio.Reader, out, taskID string) int {
	line(`{"type":"session","sessionId":"session-1","model":"m","pluginErrors":[]}`)
	line(`{"type":"idle","sessionId":"session-1","costUsd":0.5,"numTurns":3}`)
	line(`{"type":"permission.waiting","questionId":"question-1","toolName":"Bash","expiresAt":"2026-12-01T09:15:00Z"}`)
	if !awaitCancel(stdin, out, taskID) {
		return 2
	}
	return 0
}

// doneThenWait finishes the task and stays until it is cancelled.
func doneThenWait(stdin *bufio.Reader, out, taskID string) int {
	line(`{"type":"session","sessionId":"session-1","model":"m","pluginErrors":[]}`)
	line(`{"type":"result","outcome":"done","sessionId":"session-1","answer":"Finished.","errors":[],"costUsd":0.5,"numTurns":3,"durationMs":10}`)
	line(`{"type":"permission.waiting","questionId":"question-1","toolName":"Bash","expiresAt":"2026-12-01T09:15:00Z"}`)
	if !awaitCancel(stdin, out, taskID) {
		return 2
	}
	return 0
}

// cancelThenRelease answers a cancel only once the test has released it.
func cancelThenRelease(stdin *bufio.Reader, out, taskID string) int {
	line(`{"type":"session","sessionId":"session-1","model":"m","pluginErrors":[]}`)
	if !awaitCancel(stdin, out, taskID) {
		return 2
	}
	for {
		if _, err := os.Stat(filepath.Join(out, "release-"+taskID)); err == nil {
			line(`{"type":"result","outcome":"cancelled","errors":[],"durationMs":10}`)
			return 3
		}
		time.Sleep(5 * time.Millisecond)
	}
}

func waitForTokenGone() {
	for {
		if _, err := os.Stat(os.Getenv("FLIGHT_RULES_GITHUB_APP_TOKEN_FILE")); errors.Is(err, fs.ErrNotExist) {
			return
		}
		time.Sleep(5 * time.Millisecond)
	}
}
