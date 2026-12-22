package command

import (
	"context"
	"testing"

	"github.com/google/go-cmp/cmp"

	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

type fixedHost struct{ info standards.BenchInfoV1Payload }

func (h fixedHost) Info(context.Context) (standards.BenchInfoV1Payload, error) {
	return h.info, nil
}

func TestSupervisedHostWithoutASupervisorLeavesTheHostsTasksFieldAlone(t *testing.T) {
	reason := "Node is missing"
	want := standards.BenchInfoV1Payload{Tasks: &standards.BenchInfoV1PayloadTasks{Ready: false, Reason: &reason}}

	got, err := supervisedHost{host: fixedHost{info: want}}.Info(t.Context())

	if err != nil {
		t.Fatalf("Info() failed: %v", err)
	}
	if diff := cmp.Diff(want, got); diff != "" {
		t.Errorf("Info() with no supervisor (-want +got):\n%s", diff)
	}
}

func TestSupervisedHostWithoutASupervisorReportsWhyTheBuildRunsNoTasks(t *testing.T) {
	off := "tasks are off: this daemon build has no embedded runner"
	want := standards.BenchInfoV1Payload{Tasks: &standards.BenchInfoV1PayloadTasks{Ready: false, Reason: &off}}

	got, err := supervisedHost{host: fixedHost{info: standards.BenchInfoV1Payload{}}, off: off}.Info(t.Context())

	if err != nil {
		t.Fatalf("Info() failed: %v", err)
	}
	if diff := cmp.Diff(want, got); diff != "" {
		t.Errorf("Info() with tasks off (-want +got):\n%s", diff)
	}
}
