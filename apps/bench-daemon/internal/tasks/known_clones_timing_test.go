package tasks

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"testing/synctest"
	"time"
)

// hungDiskGit answers as git would for clones of owner/repo, except in the
// folder on a hung disk, where it answers only once its context ends.
type hungDiskGit struct {
	GitRunner

	hung string
}

func (h hungDiskGit) Capture(ctx context.Context, _ []string, _ string, args ...string) ([]byte, []byte, error) {
	dir := args[slices.Index(args, "-C")+1]
	if dir == h.hung {
		<-ctx.Done()
		return nil, nil, ctx.Err()
	}
	if slices.Contains(args, "get-url") {
		return []byte("https://github.com/owner/repo.git\n"), nil, nil
	}
	return []byte(filepath.Join(dir, ".git") + "\n"), nil, nil
}

func TestGitWorkspacesGoPastACloneOnAHungDisk(t *testing.T) {
	base, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	hung, answering := filepath.Join(base, "hung"), filepath.Join(base, "answering")
	records := filepath.Join(base, "records")
	for _, dir := range []string{hung, answering, records} {
		if err := os.Mkdir(dir, 0o700); err != nil {
			t.Fatal(err)
		}
	}
	for name, cwd := range map[string]string{"a": hung, "b": answering} {
		content, err := json.Marshal(map[string]string{"sessionId": name, "harness": "claude-code", "kind": "epic", "id": "1", "cwd": cwd})
		if err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(records, name+".json"), content, 0o600); err != nil {
			t.Fatal(err)
		}
	}

	synctest.Test(t, func(t *testing.T) {
		workspaces := NewGitWorkspaces(filepath.Join(base, "tasks"), records, hungDiskGit{hung: hung})

		if err := workspaces.SeeClones(t.Context()); err != nil {
			t.Fatalf("SeeClones() failed: %v", err)
		}
		known, _, err := workspaces.knownClones()
		if err != nil || len(known) != 1 || known[0].Clone != answering {
			t.Fatalf("knownClones() = %v, %v, want only %s", known, err, answering)
		}

		if err := workspaces.writeKnownClones([]knownClone{{Clone: hung, Repository: "owner/repo"}, known[0]}); err != nil {
			t.Fatal(err)
		}
		if got, ok := workspaces.rememberedClone(t.Context(), "owner/repo"); !ok || got != answering {
			t.Errorf("rememberedClone() = %q, %t, want %q", got, ok, answering)
		}
	})
}

// failingSight fails to see the clones for as long as failures lasts.
type failingSight struct {
	Workspaces

	failures []bool
	passes   int
}

func (f *failingSight) SeeClones(context.Context) error {
	f.passes++
	if f.passes <= len(f.failures) && f.failures[f.passes-1] {
		return errors.New("the disk is slow")
	}
	return nil
}

func TestSupervisorLogsAFailureToSeeClonesOnceUntilItRecovers(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		workspaces := &failingSight{failures: []bool{true, true, false, true}}
		var output strings.Builder
		supervisor := &Supervisor{Workspaces: workspaces, Out: &output}
		ctx, cancel := context.WithCancel(t.Context())
		stopped := make(chan struct{})
		go func() {
			defer close(stopped)
			supervisor.keepSeeingClones(ctx)
		}()

		for range workspaces.failures {
			synctest.Wait()
			<-time.After(seeClonesEvery)
		}
		synctest.Wait()
		cancel()
		<-stopped

		if workspaces.passes != 5 {
			t.Errorf("passes = %d, want one at once and one a minute", workspaces.passes)
		}
		if got := strings.Count(output.String(), "the disk is slow"); got != 2 {
			t.Errorf("output = %q, want the failure logged twice", output.String())
		}
	})
}
