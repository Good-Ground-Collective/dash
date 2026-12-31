package tasks

import (
	"slices"
	"strings"
	"testing"

	"github.com/google/go-cmp/cmp"
)

func TestARunnerOnTheHostIsToldSoWhateverTheDaemonAndItsStateSay(t *testing.T) {
	supervisor := &Supervisor{Environ: func() []string { return []string{"DASH_TASK_SANDBOX=container"} }}
	for name, marked := range map[string]bool{"a run never in a container": false, "a run whose state is marked boxed": true} {
		t.Run(name, func(t *testing.T) {
			env := supervisor.runnerEnvironment(Environment{Boxed: marked}, "task-1", &runIdentity{}, nil)

			said := slices.DeleteFunc(env, func(entry string) bool { return !strings.HasPrefix(entry, "DASH_TASK_SANDBOX=") })
			if diff := cmp.Diff([]string{"DASH_TASK_SANDBOX=host"}, said); diff != "" {
				t.Errorf("runnerEnvironment(Boxed: %t) (-want +got):\n%s", marked, diff)
			}
		})
	}
}
