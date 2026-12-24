package tasks_test

import (
	"bufio"
	"encoding/json"
	"fmt"
	"strings"
)

const (
	linesPrefix = "lines-"
	stepPrefix  = "step-"
	ackPrefix   = "ack-"
	workPrefix  = "work-"
	sentPrefix  = "sent-"
)

// runWantedBehaviour runs the behaviours that choose when they want the owner's
// messages, and answers 0 for a behaviour it does not have.
func runWantedBehaviour(behaviour string, stdin *bufio.Reader, out, taskID string) int {
	switch behaviour {
	case "at-a-step":
		return atAStep(stdin, out, taskID)
	case "idle-between-turns":
		return idleBetweenTurns(stdin, out, taskID)
	case "idle-then-working":
		return idleThen(`{"type":"text","text":"working"}`, stdin, out, taskID)
	case "idle-then-turn-start":
		return idleThen(`{"type":"turn.start"}`, stdin, out, taskID)
	case "converse-after-release":
		return converseAfterRelease(stdin, out, taskID)
	}
	return 0
}

// converseAfterRelease is a chat runner that reads nothing until released. It
// wants the messages only once the test says they are all sent, so the read that
// ask starts holds every one of them.
func converseAfterRelease(stdin *bufio.Reader, out, taskID string) int {
	waitForRelease(out, sentPrefix+taskID)
	line(wantedWhileIdle)
	waitForRelease(out, taskID)
	return converse(stdin, out, taskID)
}

// atAStep is a chat runner in a turn that does not end. It acknowledges the
// first message it reads. Released to take a step, it wants the messages once,
// and acknowledges those it was then written only when released to.
func atAStep(stdin *bufio.Reader, out, taskID string) int {
	line(`{"type":"session","sessionId":"session-1","model":"m","pluginErrors":[]}`)
	first := readUntil(stdin, out, taskID, `"type":"message"`)
	acknowledge(first)

	waitForRelease(out, stepPrefix+taskID)
	line(`{"type":"messages.wanted","mode":"once","askId":1}`)
	atStep := readUntil(stdin, out, taskID, `"type":"messages.done"`)

	waitForRelease(out, ackPrefix+taskID)
	acknowledge(atStep)
	return waitForCancel(stdin, out, taskID)
}

// idleBetweenTurns is a chat runner that wants the messages while it is idle
// and keeps what it reads.
func idleBetweenTurns(stdin *bufio.Reader, out, taskID string) int {
	line(`{"type":"session","sessionId":"session-1","model":"m","pluginErrors":[]}`)
	line(wantedWhileIdle)
	return readUntilCancel(stdin, out, taskID)
}

// idleThen is a chat runner that wants the messages while it is idle, and
// writes the line that shows it is working again when released to.
func idleThen(working string, stdin *bufio.Reader, out, taskID string) int {
	line(`{"type":"session","sessionId":"session-1","model":"m","pluginErrors":[]}`)
	line(wantedWhileIdle)
	waitForRelease(out, workPrefix+taskID)
	line(working)
	return readUntilCancel(stdin, out, taskID)
}

func readUntilCancel(stdin *bufio.Reader, out, taskID string) int {
	readUntil(stdin, out, taskID, `"type":"cancel"`)
	line(`{"type":"result","outcome":"cancelled","errors":[],"durationMs":10}`)
	return 3
}

// readUntil reads lines until one holds marker or stdin ends, logging each, and
// answers them.
func readUntil(stdin *bufio.Reader, out, taskID, marker string) []string {
	var lines []string
	for {
		received, err := stdin.ReadString('\n')
		if err != nil {
			return lines
		}
		appendTo(out, linesPrefix+taskID+".jsonl", received)
		lines = append(lines, received)
		if strings.Contains(received, marker) {
			return lines
		}
	}
}

// acknowledge tells the daemon the runner queued each message among the lines.
func acknowledge(lines []string) {
	for _, received := range lines {
		var head struct {
			Type string `json:"type"`
			ID   string `json:"id"`
		}
		if json.Unmarshal([]byte(received), &head) == nil && head.Type == "message" {
			line(fmt.Sprintf(`{"type":"message.ack","id":%q}`, head.ID))
		}
	}
}
