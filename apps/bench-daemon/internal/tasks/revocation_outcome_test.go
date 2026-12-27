package tasks

import (
	"testing"

	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

func TestOutcomeOfARunWhoseCredentialsWereRevoked(t *testing.T) {
	const (
		done      = standards.TaskResultV1PayloadOutcomeDone
		failed    = standards.TaskResultV1PayloadOutcomeFailed
		cancelled = standards.TaskResultV1PayloadOutcomeCancelled
	)
	cases := []struct {
		name     string
		run      taskRun
		want     standards.TaskResultV1PayloadOutcome
		wantCode string
	}{
		{"the runner answers cancelled", taskRun{result: &resultLine{Outcome: outcomeCancelled}}, failed, codeCredentialsRevoked},
		{"the runner finishes once asked to stop", taskRun{result: &resultLine{Outcome: outcomeDone}}, failed, codeCredentialsRevoked},
		{"the runner had finished first", taskRun{result: &resultLine{Outcome: outcomeDone}, finishedBeforeRevocation: true}, done, ""},
		{"the time limit came due too", taskRun{timedOut: true}, failed, codeCredentialsRevoked},
		{"the silence limit came due too", taskRun{silent: true}, failed, codeCredentialsRevoked},
		{"the owner cancelled too", taskRun{ownerCancelled: true}, cancelled, ""},
		{"the owner cancelled and the runner then finished", taskRun{ownerCancelled: true, result: &resultLine{Outcome: outcomeDone}}, cancelled, ""},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			run := tc.run
			run.supervisor, run.credentialsRevoked = &Supervisor{}, true

			got := run.outcome(nil)

			code := ""
			if got.Failure != nil {
				code = got.Failure.Code
			}
			if got.Outcome != tc.want || code != tc.wantCode {
				t.Errorf("outcome() = %q %q, want %q %q", got.Outcome, code, tc.want, tc.wantCode)
			}
		})
	}
}
