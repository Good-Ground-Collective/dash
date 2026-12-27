package tasks

import (
	"testing"
	"time"
)

func TestQueueLinesTakesNoMoreOnceTooManyBytesWait(t *testing.T) {
	read, handled := make(chan lineEvent), make(chan lineEvent)
	go queueLines(read, handled)
	const lines = maxWaitingBytes / maxLineBytes
	for i := range lines {
		read <- lineEvent{line: i, size: maxLineBytes}
	}

	select {
	case read <- lineEvent{}:
		t.Fatal("took a line past the limit")
	case <-time.After(50 * time.Millisecond):
	}

	if got := (<-handled).line; got != 0 {
		t.Errorf("first line = %v, want 0", got)
	}
	read <- lineEvent{line: lines, size: maxLineBytes}
	close(read)
	want := 1
	for event := range handled {
		if event.line != want {
			t.Errorf("line = %v, want %d", event.line, want)
		}
		want++
	}
	if want != lines+1 {
		t.Errorf("passed on %d lines, want %d", want, lines+1)
	}
}
