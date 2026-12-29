//go:build unix

package tasks_test

import (
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"
)

func TestEveryEndingOfATaskOnThisMachineLeavesNothing(t *testing.T) {
	var limits <-chan *time.Timer
	started := func(b *bench, taskID string) { b.file("start-" + taskID + ".json") }
	expire := func(b *bench, id string, _ func()) {
		started(b, id)
		(<-limits).Reset(0)
	}
	holdLimit := func(b *bench) { limits = holdTheLimit(b) }
	cases := []struct {
		name, behaviour string
		chat            bool
		setup           func(b *bench)
		end             func(b *bench, taskID string, stop func())
	}{
		{name: "done", behaviour: "done"},
		{name: "failed", behaviour: "failed"},
		{name: "cancelled", behaviour: "wait-for-cancel", end: func(b *bench, id string, _ func()) {
			started(b, id)
			b.server.RequestTaskCancel(id)
		}},
		{name: "time limit", behaviour: "wait-for-cancel", setup: holdLimit, end: expire},
		{name: "silence limit", behaviour: "wait-for-cancel", chat: true, setup: holdLimit, end: expire},
		{name: "lease lost", behaviour: "wait-for-cancel", end: func(b *bench, id string, _ func()) {
			started(b, id)
			b.server.ExpireTaskLease(id)
		}},
		{name: "shutdown", behaviour: "wait-for-cancel", end: func(b *bench, id string, stop func()) {
			started(b, id)
			stop()
		}},
	}
	for _, test := range cases {
		t.Run(test.name, func(t *testing.T) {
			gitSetup(t)
			repos := newRepos(t)
			repos.record("session-0", "owner/repo", repos.clone)
			b := newBench(t, test.behaviour)
			b.link.repository = new("owner/repo")
			b.supervisor.Workspaces = repos.workspaces(gitHubURL)
			root := repos.root
			if test.setup != nil {
				test.setup(b)
			}
			var id string
			if test.chat {
				id = b.server.QueueChat("talk")
			} else {
				id = b.server.QueueTask("work")
			}
			stop := b.start()
			if test.end != nil {
				test.end(b, id, stop)
			}
			started(b, id)

			waitFor(t, "the folder removed", func() bool {
				return gone(filepath.Join(root, id)) && len(ledgerEntries(t, root)) == 0
			})
			launches, err := filepath.Glob(filepath.Join(b.out, launchPrefix+"*"))
			if err != nil || len(launches) != 1 {
				t.Fatalf("launch files = %v, %v, want one", launches, err)
			}
			pid, err := strconv.Atoi(strings.TrimSuffix(strings.TrimPrefix(filepath.Base(launches[0]), launchPrefix), ".txt"))
			if err != nil {
				t.Fatal(err)
			}
			waitFor(t, "the runner's process group gone", func() bool { return groupIsGone(pid) })
			if listed := git(t, repos.clone, "worktree", "list", "--porcelain"); strings.Count(listed, "worktree ") != 1 {
				t.Errorf("worktrees of the clone = %q, want the clone alone", listed)
			}
			b.wantNoRunFolders()
			b.wantStateEnded(id)
		})
	}
}
