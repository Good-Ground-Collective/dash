package tasks_test

import (
	"bufio"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"
)

const (
	receivedPrefix  = "received-"
	interruptPrefix = "interrupt-"
	controlPrefix   = "control-"
	releasePrefix   = "release-"
	floodDeltas     = 3000
	wantedWhileIdle = `{"type":"messages.wanted","mode":"idle"}`
)

// converse is a chat runner that answers every message: it acknowledges the
// message, streams a delta, writes the echo as finished text and a tool line,
// and ends the turn. It keeps every message and interrupt it reads for the test,
// and stops on a cancel.
func converse(stdin *bufio.Reader, out, taskID string) int {
	return conversation(stdin, out, taskID, false)
}

// conversation is converse, going idle after the first message is answered when
// idleAfterAnswer is set.
func conversation(stdin *bufio.Reader, out, taskID string, idleAfterAnswer bool) int {
	line(`{"type":"session","sessionId":"session-1","model":"m","pluginErrors":[]}`)
	line(wantedWhileIdle)
	for {
		received, err := stdin.ReadString('\n')
		if err != nil {
			return 0
		}

		var head struct {
			Type string `json:"type"`
			ID   string `json:"id"`
			Text string `json:"text"`
		}
		if err := json.Unmarshal([]byte(received), &head); err != nil {
			return 2
		}
		switch head.Type {
		case "message":
			appendTo(out, receivedPrefix+taskID+".jsonl", received)
			answer(head.ID, head.Text)
			if idleAfterAnswer {
				line(`{"type":"idle","sessionId":"session-1"}`)
				return 0
			}
			line(wantedWhileIdle)
		case "interrupt":
			appendTo(out, interruptPrefix+taskID, received)
		case "pause", "resume", "stop":
			appendTo(out, controlPrefix+taskID, received)
		case "cancel":
			keep(out, "cancel-"+taskID+".json", received)
			line(`{"type":"result","outcome":"cancelled","errors":[],"durationMs":10}`)
			return 3
		}
	}
}

func answer(id, text string) {
	line(fmt.Sprintf(`{"type":"message.ack","id":%q}`, id))
	line(`{"type":"text.delta","text":"echo"}`)
	time.Sleep(60 * time.Millisecond)
	line(fmt.Sprintf(`{"type":"text","text":%q}`, "echo: "+text))
	line(`{"type":"tool","toolName":"Read","input":"{\"file\":\"a\"}","truncated":false}`)
	line(`{"type":"turn.end","outcome":"completed","sessionId":"session-1","errors":[],"durationMs":5}`)
}

// waitForRelease holds the runner until the test creates the release file of
// the task in its output folder.
func waitForRelease(out, taskID string) {
	for {
		if _, err := os.Stat(filepath.Join(out, releasePrefix+taskID)); err == nil {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
}

// answerThenIdleOnRelease is a chat runner that answers its first message and
// then stays alive until the test releases it, when it goes idle.
func answerThenIdleOnRelease(stdin *bufio.Reader, out, taskID string) int {
	line(`{"type":"session","sessionId":"session-1","model":"m","pluginErrors":[]}`)
	line(wantedWhileIdle)
	for {
		received, err := stdin.ReadString('\n')
		if err != nil {
			return 0
		}

		var head struct {
			Type string `json:"type"`
			ID   string `json:"id"`
			Text string `json:"text"`
		}
		if err := json.Unmarshal([]byte(received), &head); err != nil {
			return 2
		}
		if head.Type != "message" {
			continue
		}
		answer(head.ID, head.Text)
		waitForRelease(out, taskID)
		line(`{"type":"idle","sessionId":"session-1"}`)
		return 0
	}
}

// idleOnMessage is a chat runner that closes its input as the owner's first
// message reaches it: it reads the message without acknowledging it, and goes
// idle.
func idleOnMessage(stdin *bufio.Reader, out, taskID string) int {
	line(`{"type":"session","sessionId":"session-1","model":"m","pluginErrors":[]}`)
	line(wantedWhileIdle)
	for {
		received, err := stdin.ReadString('\n')
		if err != nil {
			return 0
		}
		if strings.Contains(received, `"message"`) {
			appendTo(out, "unacked-"+taskID+".jsonl", received)
			line(`{"type":"idle","sessionId":"session-1"}`)
			return 0
		}
	}
}

// flood writes far more streamed text than Dash could be sent, then finished
// text and its result.
func flood() int {
	line(`{"type":"session","sessionId":"session-1","model":"m","pluginErrors":[]}`)
	for range floodDeltas {
		line(`{"type":"text.delta","text":"a streamed fragment of the answer that goes on"}`)
	}
	line(`{"type":"text","text":"the flooded answer"}`)
	line(`{"type":"result","outcome":"done","sessionId":"session-1","answer":"flooded","errors":[],"durationMs":10}`)
	return 0
}

// appendTo adds content to a file the test reads, and ends the runner when it
// cannot.
func appendTo(dir, name, content string) {
	file, err := os.OpenFile(filepath.Join(dir, name), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600)
	if err != nil {
		_, _ = fmt.Fprintln(os.Stderr, err)
		os.Exit(2)
	}
	if _, err := file.WriteString(content); err != nil {
		_, _ = fmt.Fprintln(os.Stderr, err)
		os.Exit(2)
	}
	if err := file.Close(); err != nil {
		_, _ = fmt.Fprintln(os.Stderr, err)
		os.Exit(2)
	}
}
