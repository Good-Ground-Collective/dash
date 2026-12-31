package command_test

import (
	"context"
	"io"
	"sync/atomic"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dashtest"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sampling"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

type toolchainHost struct{ reason string }

func (h toolchainHost) Info(ctx context.Context) (standards.BenchInfoV1Payload, error) {
	info, err := namedHost{}.Info(ctx)
	info.Tasks = &standards.BenchInfoV1PayloadTasks{Ready: h.reason == ""}
	if h.reason != "" {
		info.Tasks.Reason = &h.reason
	}
	return info, err
}

type taskInfo struct {
	ready  bool
	reason string
}

func latestTaskInfo(t *testing.T, server *dashtest.Server) (taskInfo, bool) {
	t.Helper()

	infos := server.InfoMessages()
	if len(infos) == 0 {
		return taskInfo{}, false
	}
	var message standards.BenchInfoV1
	if err := message.UnmarshalJSON(infos[len(infos)-1]); err != nil {
		t.Fatalf("bench.info is not valid: %v", err)
	}
	field := message.Payload.Tasks
	if field == nil {
		return taskInfo{}, true
	}
	got := taskInfo{ready: field.Ready}
	if field.Reason != nil {
		got.reason = *field.Reason
	}
	return got, true
}

func infoBench(t *testing.T, host sampling.Host, refused time.Duration) servedBench {
	t.Helper()

	s := reportingBench(t, &steadyMeter{})
	s.daemon.Host = host
	s.daemon.Timing.InfoCheck = 5 * time.Millisecond
	template, _ := newTaskBench(t, doneScript)
	template.RefusedPoll = refused
	s.daemon.Tasks = template
	s.server.RefuseTasks(true)
	return s
}

func waitForTaskInfo(t *testing.T, s servedBench, want taskInfo) {
	t.Helper()

	waitFor(t, "bench.info tasks to say "+want.reason, func() bool {
		got, ok := latestTaskInfo(t, s.server)
		return ok && got == want
	})
}

func TestServeReportsTheSupervisorsReasonInBenchInfoWhenDashRefusesTasks(t *testing.T) {
	s := infoBench(t, toolchainHost{}, time.Hour)
	s.start(t)

	waitForTaskInfo(t, s, taskInfo{ready: false, reason: tasks.NotPermittedReason})
	s.stop()

	got, _ := latestTaskInfo(t, s.server)
	if want := (taskInfo{ready: false, reason: "Paired without the task permission"}); got != want {
		t.Errorf("bench.info tasks = %+v, want %+v", got, want)
	}
}

func TestServeReportsTheToolchainStatusOnceTheSupervisorsReasonIsCleared(t *testing.T) {
	s := infoBench(t, toolchainHost{}, 5*time.Millisecond)
	s.start(t)
	waitForTaskInfo(t, s, taskInfo{ready: false, reason: tasks.NotPermittedReason})

	s.server.RefuseTasks(false)

	waitForTaskInfo(t, s, taskInfo{ready: true})
	s.stop()
}

func TestServeKeepsTheToolchainReasonWhileTheSupervisorHasNone(t *testing.T) {
	s := infoBench(t, toolchainHost{reason: "Node is missing"}, time.Hour)
	s.server.RefuseTasks(false)
	s.start(t)

	waitForTaskInfo(t, s, taskInfo{ready: false, reason: "Node is missing"})
	s.stop()
}

// finishingTests are folder tests that end when the test says, and note when
// they are stopped.
type finishingTests struct {
	finish, tested chan struct{}
	ready, stopped atomic.Bool
}

func (f *finishingTests) Run(ctx context.Context, _ io.Writer) {
	select {
	case <-f.finish:
		f.ready.Store(true)
		f.tested <- struct{}{}
		<-ctx.Done()
	case <-ctx.Done():
	}
	f.stopped.Store(true)
}

func (f *finishingTests) Tested() <-chan struct{} { return f.tested }

type testingHost struct{ tests *finishingTests }

func (h testingHost) Info(ctx context.Context) (standards.BenchInfoV1Payload, error) {
	reason := "still testing"
	if h.tests.ready.Load() {
		reason = ""
	}
	return toolchainHost{reason: reason}.Info(ctx)
}

func TestServeDescribesTheBenchAsSoonAsItsFoldersAreTestedAndStopsTheTests(t *testing.T) {
	tests := &finishingTests{finish: make(chan struct{}), tested: make(chan struct{}, 1)}
	s := reportingBench(t, &steadyMeter{})
	s.daemon.Host = testingHost{tests: tests}
	s.daemon.Timing.InfoCheck = time.Hour
	s.daemon.FolderTests = tests
	s.start(t)
	waitForTaskInfo(t, s, taskInfo{ready: false, reason: "still testing"})

	close(tests.finish)

	waitForTaskInfo(t, s, taskInfo{ready: true})
	s.stop()
	if !tests.stopped.Load() {
		t.Error("the daemon stopped before its folder tests had")
	}
}
