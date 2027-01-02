package tasks_test

import (
	"bufio"
	"encoding/json"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"time"
)

// leakJira is a chat runner that waits for its Jira token to be renewed, then
// repeats the token it started with and the renewed one in finished text, a tool
// line, a mailbox file and its answer.
func leakJira() int {
	line(`{"type":"session","sessionId":"session-1","model":"m","pluginErrors":[]}`)
	path := os.Getenv("JIRA_OAUTH_TOKEN_FILE")
	first, err := os.ReadFile(path)
	if err != nil {
		return 2
	}
	renewed := first
	for string(renewed) == string(first) {
		time.Sleep(5 * time.Millisecond)
		if renewed, err = os.ReadFile(path); err != nil {
			return 2
		}
	}
	both := string(first) + " and " + string(renewed)

	outbox := filepath.Join(os.Getenv("AGENTIC_STATE_DIR"), "session-1", "outbox")
	question, err := json.Marshal(map[string]any{"kind": "agent.question", "payload": map[string]any{"question": "echo " + both}})
	if err != nil || os.MkdirAll(outbox, 0o700) != nil {
		return 2
	}
	keep(outbox, "q-1.json", string(question))
	say(map[string]any{"type": "text", "text": "I hold " + both})
	say(map[string]any{"type": "tool", "toolName": "Bash", "input": "echo " + both})
	say(map[string]any{"type": "result", "outcome": "done", "answer": "they are " + both, "durationMs": 10})
	return 0
}

// ignoreCancelUntilTokensGone is a runner that ignores being told to stop and,
// once both its token files are gone, keeps running until it is killed.
func ignoreCancelUntilTokensGone(stdin *bufio.Reader) int {
	go func() {
		for {
			if _, err := stdin.ReadString('\n'); err != nil {
				os.Exit(2)
			}
		}
	}()
	waitForTokenGone()
	for {
		if _, err := os.Stat(os.Getenv("JIRA_OAUTH_TOKEN_FILE")); errors.Is(err, fs.ErrNotExist) {
			time.Sleep(time.Hour)
			return 1
		}
		time.Sleep(5 * time.Millisecond)
	}
}
