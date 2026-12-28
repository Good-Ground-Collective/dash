package tasks

import (
	"testing"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
)

func TestNoteControlWritesAControlTheFullQueueRefusedOnce(t *testing.T) {
	tests := []struct {
		name  string
		asked []dash.MissionControl
		want  []string
	}{
		{name: "pause", asked: []dash.MissionControl{dash.ControlPause}, want: []string{`{"type":"pause"}` + "\n"}},
		{name: "stop then pause", asked: []dash.MissionControl{dash.ControlStop, dash.ControlPause}, want: []string{`{"type":"stop"}` + "\n"}},
		{name: "stop then resume", asked: []dash.MissionControl{dash.ControlStop, dash.ControlResume}, want: []string{`{"type":"stop"}` + "\n"}},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			runner := &child{runnerPipes: runnerPipes{outbox: newOutbox()}}
			pump := &messagePump{relay: &chatRelay{supervisor: &Supervisor{}}, runner: runner}
			if err := runner.outbox.push(make([]byte, maxQueuedBytes)); err != nil {
				t.Fatalf("push(full) = %v, want it queued", err)
			}
			for _, asked := range test.asked {
				pump.noteControl(asked)
			}
			drained(t, runner.outbox, 1)

			pump.noteControl("")
			pump.noteControl("")

			got := drained(t, runner.outbox, len(runner.outbox.lines))
			if diff := cmp.Diff(test.want, got); diff != "" {
				t.Errorf("lines after asking %q of a full queue (-want +got):\n%s", test.asked, diff)
			}
		})
	}
}
