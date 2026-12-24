package tasks_test

import (
	"strings"
	"testing"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
)

func TestSupervisorWritesEachMissionControlToTheRunnerOnce(t *testing.T) {
	b := newBench(t, "converse")
	chat := startedChat(t, b, "Hello?")

	var want []string
	for _, control := range []dash.MissionControl{dash.ControlPause, dash.ControlResume, dash.ControlStop} {
		b.server.ControlChat(chat, control)
		want = append(want, `{"type":"`+string(control)+`"}`)
		logged(t, b, controlPrefix+chat, len(want))
		morePolls(t, b, 3)
	}

	var got []string
	for _, line := range logged(t, b, controlPrefix+chat, len(want)) {
		got = append(got, strings.TrimSpace(line))
	}
	if diff := cmp.Diff(want, got); diff != "" {
		t.Errorf("control lines the runner read (-want +got):\n%s", diff)
	}
}
