package tasks

import (
	"bytes"
	"errors"
	"testing"

	"github.com/google/go-cmp/cmp"
)

func drained(t *testing.T, o *outbox, count int) []string {
	t.Helper()

	stop := make(chan struct{})
	var lines []string
	for range count {
		line, ok := o.next(stop)
		if !ok {
			t.Fatalf("next() = no line after %d, want %d lines", len(lines), count)
		}
		lines = append(lines, string(line))
	}
	return lines
}

func TestOutboxQueuesManyLinesWithoutDroppingAny(t *testing.T) {
	o := newOutbox()
	var want []string
	for i := range 50 {
		line := string(rune('a'+i%26)) + "\n"
		want = append(want, line)
		if err := o.push([]byte(line)); err != nil {
			t.Fatalf("push(%q) = %v, want the line queued with %d waiting", line, err, i)
		}
	}

	if diff := cmp.Diff(want, drained(t, o, len(want))); diff != "" {
		t.Errorf("lines out (-want +got):\n%s", diff)
	}
}

func TestOutboxIsBoundedByBytesWaiting(t *testing.T) {
	o := newOutbox()
	large := bytes.Repeat([]byte("x"), maxQueuedBytes/2+1)
	if err := o.push(large); err != nil {
		t.Fatalf("push(first half) = %v, want it queued", err)
	}

	if err := o.push(large); !errors.Is(err, errOutboxFull) {
		t.Errorf("push(second half) = %v, want errOutboxFull while the first still waits", err)
	}

	drained(t, o, 1)
	if err := o.push(large); err != nil {
		t.Errorf("push(second half) after the first was written = %v, want it queued", err)
	}
}

func TestOutboxRefusesALineThatCouldNeverFit(t *testing.T) {
	err := newOutbox().push(make([]byte, maxQueuedBytes+1))

	if err == nil || errors.Is(err, errOutboxFull) {
		t.Errorf("push(over the bound) = %v, want an error that is not errOutboxFull, because waiting never helps", err)
	}
}

func TestOutboxWritesAFirstLineAheadOfTheOthersWhateverTheyHold(t *testing.T) {
	o := newOutbox()
	if err := o.push(bytes.Repeat([]byte("x"), maxQueuedBytes)); err != nil {
		t.Fatalf("push(full) = %v", err)
	}

	o.pushFirst([]byte("cancel\n"))

	if got := drained(t, o, 1); got[0] != "cancel\n" {
		t.Errorf("first line out = %q, want the cancel", got[0])
	}
}

func TestOutboxWritesAFirstLineBehindAnUnwrittenStartLineAndAheadOfTheOthers(t *testing.T) {
	o := newOutbox()
	o.pushStart([]byte("start\n"))
	if err := o.push([]byte("message\n")); err != nil {
		t.Fatalf("push(message) = %v", err)
	}

	o.pushFirst([]byte("cancel\n"))

	want := []string{"start\n", "cancel\n", "message\n"}
	if diff := cmp.Diff(want, drained(t, o, len(want))); diff != "" {
		t.Errorf("lines out (-want +got):\n%s", diff)
	}
}

func TestOutboxStopsWaitingForALineWhenToldTo(t *testing.T) {
	stop := make(chan struct{})
	close(stop)

	if _, ok := newOutbox().next(stop); ok {
		t.Error("next() = a line, want none once stopped")
	}
}
