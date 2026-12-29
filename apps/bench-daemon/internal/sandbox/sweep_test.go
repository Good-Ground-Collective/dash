package sandbox_test

import (
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
)

const myBench = "AAAAAAAAAAAAAAAAAAAAAAAAAA"

func benchHarness() *harness {
	h := newHarness()
	h.builder.Bench = func() string { return myBench }
	return h
}

// seed puts a container in the engine under name, with the labels.
func seed(t *testing.T, h *harness, name string, labels map[string]string) {
	t.Helper()

	if _, err := h.engine.CreateContainer(t.Context(), docker.ContainerSpec{Name: name, Labels: labels}); err != nil {
		t.Fatal(err)
	}
}

func marked(bench, name string) map[string]string {
	return map[string]string{
		sandbox.LabelBenchDaemon: "1", sandbox.LabelTaskID: taskID,
		sandbox.LabelBench: bench, sandbox.LabelContainer: name, sandbox.LabelLife: "earlier",
	}
}

func TestSweepRemovesOnlyWhatAnEarlierRunOfThisBenchMade(t *testing.T) {
	h := benchHarness()
	seed(t, h, "dash-task-task-1.db", marked(myBench, "dash-task-task-1.db"))
	seed(t, h, "other-bench", marked("BBBBBBBBBBBBBBBBBBBBBBBBBB", "other-bench"))
	seed(t, h, "old-label-only", map[string]string{sandbox.LabelBenchDaemon: "1", sandbox.LabelTaskID: taskID})
	seed(t, h, "nothing-of-dash", nil)
	seed(t, h, "made-from-a-built-image", map[string]string{sandbox.LabelBenchDaemon: "1", sandbox.LabelTaskID: taskID, sandbox.LabelBenchImage: myBench})
	seed(t, h, "made-from-a-committed-container", marked(myBench, "dash-task-task-1.db"))
	for name, bench := range map[string]string{"dash-task-mine": myBench, "dash-task-theirs": "BBBBBBBBBBBBBBBBBBBBBBBBBB", "owners": ""} {
		if _, err := h.engine.CreateNetwork(t.Context(), docker.NetworkSpec{Name: name, Labels: map[string]string{sandbox.LabelBench: bench}}); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := h.builder.Build(t.Context(), sandbox.Request{TaskID: "task-now", ClaimID: "claim-1"}); err != nil {
		t.Fatal(err)
	}

	if err := h.builder.Sweep(t.Context()); err != nil {
		t.Fatalf("Sweep() failed: %v", err)
	}

	containers, networks := h.engine.held()
	want := []string{"made-from-a-built-image", "made-from-a-committed-container", "nothing-of-dash", "old-label-only", "other-bench"}
	if diff := cmp.Diff(want, containers); diff != "" {
		t.Errorf("containers left (-want +got):\n%s", diff)
	}
	if diff := cmp.Diff([]string{"dash-task-task-now", "dash-task-theirs", "owners"}, networks); diff != "" {
		t.Errorf("networks left (-want +got):\n%s", diff)
	}
}

func TestSweepWithNoBenchValueRemovesNothingAndFails(t *testing.T) {
	h := newHarness()
	h.builder.Bench = func() string { return "" }
	seed(t, h, "dash-task-task-1.db", marked("", "dash-task-task-1.db"))

	if err := h.builder.Sweep(t.Context()); err == nil {
		t.Error("Sweep() = nil, want an error, so that it is tried again")
	}

	if containers, _ := h.engine.held(); len(containers) != 1 {
		t.Errorf("containers left = %v, want the one there was", containers)
	}
}

func TestRemovingATasksStackLeavesAnotherBenchsAndWhatWasMadeFromItsImage(t *testing.T) {
	h := benchHarness()
	labels := map[string]string{sandbox.LabelBenchDaemon: "1", sandbox.LabelTaskID: taskID}
	seed(t, h, "dash-task-task-1.db", labels)
	seed(t, h, "dash-task-task-1.cache", marked(myBench, "dash-task-task-1.cache"))
	seed(t, h, "dash-task-task-1.queue", marked("BBBBBBBBBBBBBBBBBBBBBBBBBB", "dash-task-task-1.queue"))
	seed(t, h, "eager_turing", labels)

	err := h.builder.Remove(t.Context(), taskID)

	if err == nil || !strings.Contains(err.Error(), "`docker rm -f -v dash-task-task-1.queue`") || slices.Contains(h.log.all(), "forget "+taskID) {
		t.Errorf("Remove() = %v having forgotten %v, want an error that says what was left, and the record kept", err, slices.Contains(h.log.all(), "forget "+taskID))
	}
	containers, _ := h.engine.held()
	if diff := cmp.Diff([]string{"dash-task-task-1.queue", "eager_turing"}, containers); diff != "" {
		t.Errorf("containers left (-want +got):\n%s", diff)
	}
}

func TestRemovingLeavesOtherContainersMadeFromATasksImageWithoutFailing(t *testing.T) {
	h := benchHarness()
	seed(t, h, "eager_turing", marked("BBBBBBBBBBBBBBBBBBBBBBBBBB", "dash-task-task-1.db"))

	if err := h.builder.Remove(t.Context(), taskID); err != nil || !slices.Contains(h.log.all(), "forget "+taskID) {
		t.Errorf("Remove() = %v having forgotten %v, want the record dropped", err, slices.Contains(h.log.all(), "forget "+taskID))
	}
}

func TestRemovingKeepsTheRecordWhileWhatIsNamedAsTheTasksCarriesAValueItCannotMatch(t *testing.T) {
	for name, value := range map[string]string{"the value cannot be read": "", "the value was made again": "BBBBBBBBBBBBBBBBBBBBBBBBBB"} {
		for kind, want := range map[string]string{"container": "`docker rm -f -v dash-task-task-1.db`", "network": "`docker network rm dash-task-task-1`"} {
			t.Run(name+", a "+kind, func(t *testing.T) {
				h := newHarness()
				h.builder.Bench = func() string { return value }
				if kind == "container" {
					seed(t, h, "dash-task-task-1.db", marked(myBench, "dash-task-task-1.db"))
				} else if _, err := h.engine.CreateNetwork(t.Context(), docker.NetworkSpec{Name: "dash-task-task-1", Labels: marked(myBench, "")}); err != nil {
					t.Fatal(err)
				}

				err := h.builder.Remove(t.Context(), taskID)

				containers, networks := h.engine.held()
				if err == nil || !strings.Contains(err.Error(), want) || slices.Contains(h.log.all(), "forget "+taskID) || len(containers)+len(networks) != 1 {
					t.Errorf("Remove() = %v leaving %v %v, want it left, the record kept and the command %s", err, containers, networks, want)
				}
			})
		}
	}
}

func TestEverythingAStackCreatesIsMarkedAsTheBenchs(t *testing.T) {
	h := benchHarness()
	stack, err := h.builder.Build(t.Context(), sandbox.Request{TaskID: taskID, ClaimID: "claim-1", Repository: "Owner/Name", Dir: stackRepository(t, twoServices), Boxed: true, LocalNetwork: true})
	if err != nil {
		t.Fatalf("Build() failed: %v", err)
	}
	if _, err := stack.CreateRunner(t.Context(), sandbox.RunnerSpec{Script: "/r/runner.mjs", Task: t.TempDir()}); err != nil {
		t.Fatalf("CreateRunner() failed: %v", err)
	}

	for _, spec := range h.engine.specs {
		if spec.Labels[sandbox.LabelBench] != myBench || spec.Labels[sandbox.LabelContainer] != spec.Name || spec.Labels[sandbox.LabelLife] == "" {
			t.Errorf("labels of %s = %v, want the bench's", spec.Name, spec.Labels)
		}
	}
	for _, held := range h.engine.networks {
		if held.Labels[sandbox.LabelBench] != myBench {
			t.Errorf("labels of network %s = %v, want the bench's", held.Name, held.Labels)
		}
	}
	runner := h.engine.spec(t, "dash-task-task-1.task.runner")
	at := slices.IndexFunc(runner.Mounts, func(mount docker.Mount) bool { return mount.Type == docker.VolumeMount })
	if at < 0 || !strings.HasPrefix(runner.Mounts[at].Source, "dash-pnpm-store-owner-name-") || strings.Count(runner.Mounts[at].Source, "-") != 6 {
		t.Errorf("mounts = %+v, want the store of this bench and repository", runner.Mounts)
	}
}

func TestTheBenchValueIsMadeOnceHoweverManyAskAtOnce(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "state")
	values := make([]string, 20)
	var asking sync.WaitGroup
	for i := range values {
		asking.Go(func() {
			value, err := sandbox.BenchValue(dir)
			if err != nil {
				t.Errorf("BenchValue() failed: %v", err)
			}
			values[i] = value
		})
	}
	asking.Wait()

	if values[0] == "" || len(slices.Compact(values)) != 1 {
		t.Errorf("values = %v, want one value", values)
	}
	if entries, err := os.ReadDir(dir); err != nil || len(entries) != 1 {
		t.Errorf("state folder holds %v, %v, want the value's file alone", entries, err)
	}
}

func TestABenchValueThatCannotBeHadIsAnErrorAndIsLeft(t *testing.T) {
	for name, content := range map[string]string{"empty": "", "another shape": "1\n", "two values": myBench + "\n" + myBench} {
		t.Run(name, func(t *testing.T) {
			dir := t.TempDir()
			write(t, dir, "bench-id", content)

			value, err := sandbox.BenchValue(dir)

			kept, readErr := os.ReadFile(filepath.Join(dir, "bench-id"))
			if value != "" || err == nil || readErr != nil || string(kept) != content {
				t.Errorf("BenchValue() = %q, %v with the file %q, %v; want an error and the file as it was", value, err, kept, readErr)
			}
		})
	}
	file := filepath.Join(t.TempDir(), "not-a-folder")
	write(t, filepath.Dir(file), "not-a-folder", "")
	if value, err := sandbox.BenchValue(file); value != "" || err == nil {
		t.Errorf("BenchValue() in a file = %q, %v, want an error", value, err)
	}
}
