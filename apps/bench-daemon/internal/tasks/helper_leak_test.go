package tasks_test

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"time"
)

// deltaPause lets the daemon send one delta before the runner writes more.
const deltaPause = 100 * time.Millisecond

// leakInChat is a chat runner that repeats its credentials in everything a chat
// relays: deltas that split them, finished text, a tool line and a tool input
// cut in the middle of one.
func leakInChat() {
	claude, github := os.Getenv("CLAUDE_CODE_OAUTH_TOKEN"), os.Getenv("GH_TOKEN")
	line(`{"type":"session","sessionId":"session-1","model":"m","pluginErrors":[]}`)
	for _, piece := range []string{"holding " + claude[:9], claude[9:] + " and " + github[:3], github[3:] + " now"} {
		say(map[string]any{"type": "text.delta", "text": piece})
		time.Sleep(deltaPause)
	}
	say(map[string]any{"type": "text", "text": "I hold " + claude + " and " + github})
	say(map[string]any{"type": "tool", "toolName": "Bash", "input": "echo " + claude + " " + github})
	say(map[string]any{"type": "tool", "toolName": "Read", "input": "cut " + github + " " + claude[:12], "truncated": true})
}

// leakEarlierLife is a chat runner that goes idle the first time it runs. The
// next time it repeats the first life's credentials, which its session still
// holds, in a split delta, finished text, a tool line and its answer.
func leakEarlierLife(out, taskID string) {
	line(`{"type":"session","sessionId":"session-1","model":"m","pluginErrors":[]}`)
	if countLives(out, taskID) == 0 {
		keep(out, fmt.Sprintf("life-%s-1", taskID), "")
		line(`{"type":"idle","sessionId":"session-1"}`)
		return
	}

	for _, piece := range []string{"holding " + fakeClaudeToken[:9], fakeClaudeToken[9:] + " and " + fakeGitHubToken + " now"} {
		say(map[string]any{"type": "text.delta", "text": piece})
		time.Sleep(deltaPause)
	}
	both := fakeClaudeToken + " and " + fakeGitHubToken
	say(map[string]any{"type": "text", "text": "I held " + both})
	say(map[string]any{"type": "tool", "toolName": "Bash", "input": "echo " + both})
	say(map[string]any{"type": "result", "outcome": "done", "answer": "they were " + both, "durationMs": 10})
}

// leakRefreshedInDelta is a chat runner that streams the refreshed token split
// between two deltas.
func leakRefreshedInDelta() {
	line(`{"type":"session","sessionId":"session-1","model":"m","pluginErrors":[]}`)
	token := refreshedToken()
	for _, piece := range []string{"holding " + token[:9], token[9:] + " now"} {
		say(map[string]any{"type": "text.delta", "text": piece})
		time.Sleep(deltaPause)
	}
}

// leakInAnswer is a runner whose answer repeats its credentials.
func leakInAnswer() {
	answer := "they are " + os.Getenv("CLAUDE_CODE_OAUTH_TOKEN") + " and " + os.Getenv("GH_TOKEN")
	say(map[string]any{"type": "result", "outcome": "done", "answer": answer, "durationMs": 10})
}

// leakToMailbox is a runner that leaves a permission question repeating its
// credentials waiting in its session's outbox, then finishes.
func leakToMailbox() int {
	outbox := filepath.Join(os.Getenv("AGENTIC_STATE_DIR"), "session-1", "outbox")
	question, err := json.Marshal(map[string]any{
		"kind":    "agent.question",
		"payload": map[string]any{"question": "echo " + os.Getenv("CLAUDE_CODE_OAUTH_TOKEN") + " " + os.Getenv("GH_TOKEN")},
	})
	if err != nil || os.MkdirAll(outbox, 0o700) != nil {
		return 2
	}
	keep(outbox, "q-1.json", string(question))
	line(`{"type":"result","outcome":"done","answer":"ok","errors":[],"durationMs":10}`)
	return 0
}

// say writes the value as a runner line.
func say(value map[string]any) {
	encoded, err := json.Marshal(value)
	if err != nil {
		os.Exit(2)
	}
	line(string(encoded))
}
