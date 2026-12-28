package tasks_test

import (
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
)

func TestAnEndedChatIsToldTheBranchesItsOwnCommitsAreOn(t *testing.T) {
	saved := []string{upgradedBranch}
	cases := []struct {
		name    string
		arrange func(t *testing.T, f *chatFixture)
		want    tasks.HostWork
	}{
		{name: "nothing done", arrange: func(*testing.T, *chatFixture) {}},
		{name: "a branch not pushed", want: tasks.HostWork{Made: []string{"feature"}},
			arrange: func(t *testing.T, f *chatFixture) {
				git(t, f.dir, "checkout", "-b", "feature")
				f.commit(f.dir, "made.txt", "made")
			}},
		{name: "a branch that was pushed", want: tasks.HostWork{Made: []string{"feature"}},
			arrange: func(t *testing.T, f *chatFixture) {
				git(t, f.dir, "switch", "-c", "feature")
				f.commit(f.dir, "made.txt", "made")
				git(t, f.dir, "push", "origin", "feature")
			}},
		{name: "a branch and uncommitted work", want: tasks.HostWork{Branches: saved, Made: []string{"feature"}},
			arrange: func(t *testing.T, f *chatFixture) {
				git(t, f.dir, "checkout", "-b", "feature")
				f.commit(f.dir, "made.txt", "made")
				f.write("draft.txt", "unfinished")
			}},
		{name: "a detached commit", want: tasks.HostWork{Branches: saved},
			arrange: func(_ *testing.T, f *chatFixture) { f.commit(f.dir, "made.txt", "made") }},
		{name: "a detached commit that was pushed", want: tasks.HostWork{Made: []string{"origin/feature"}},
			arrange: func(t *testing.T, f *chatFixture) {
				f.commit(f.dir, "made.txt", "made")
				git(t, f.dir, "push", "origin", "HEAD:refs/heads/feature")
				git(t, f.dir, "fetch", "origin")
			}},
		{name: "a branch put at a detached commit", want: tasks.HostWork{Made: []string{"later"}},
			arrange: func(t *testing.T, f *chatFixture) {
				f.commit(f.dir, "made.txt", "made")
				git(t, f.dir, "branch", "later")
			}},
		{name: "several branches, the last worked on first", want: tasks.HostWork{Made: []string{"b/two", "a-one"}},
			arrange: func(t *testing.T, f *chatFixture) {
				git(t, f.dir, "checkout", "-b", "a-one")
				f.commit(f.dir, "one.txt", "one")
				git(t, f.dir, "checkout", "-b", "b/two", "origin/main")
				f.commit(f.dir, "two.txt", "two")
				git(t, f.dir, "checkout", "--detach", "origin/main")
			}},
		{name: "a renamed branch", want: tasks.HostWork{Made: []string{"after"}},
			arrange: func(t *testing.T, f *chatFixture) {
				git(t, f.dir, "checkout", "-b", "before")
				f.commit(f.dir, "made.txt", "made")
				git(t, f.dir, "branch", "-m", "after")
			}},
		{name: "a branch the owner went on with", want: tasks.HostWork{Made: []string{"feature"}},
			arrange: func(t *testing.T, f *chatFixture) {
				git(t, f.dir, "checkout", "-b", "feature")
				f.commit(f.dir, "made.txt", "made")
				git(t, f.dir, "checkout", "--detach")
				git(t, f.repos.clone, "checkout", "feature")
				f.commit(f.repos.clone, "owners.txt", "the owner's")
			}},
		{name: "a branch merged in the owner's own", want: tasks.HostWork{Made: []string{"feature"}},
			arrange: func(t *testing.T, f *chatFixture) {
				git(t, f.dir, "checkout", "-b", "feature")
				f.commit(f.dir, "made.txt", "made")
				f.commit(f.repos.clone, "owners.txt", "the owner's")
				git(t, f.repos.clone, "merge", "--no-ff", "-m", "merge it", "feature")
			}},
		{name: "a branch at the base", arrange: func(t *testing.T, f *chatFixture) {
			git(t, f.dir, "checkout", "-b", "feature")
		}},
		{name: "the owner's branch, only looked at", arrange: func(t *testing.T, f *chatFixture) {
			git(t, f.repos.clone, "checkout", "-b", "owners")
			f.commit(f.repos.clone, "owners.txt", "the owner's")
			git(t, f.repos.clone, "checkout", "main")
			git(t, f.dir, "checkout", "owners")
			git(t, f.dir, "checkout", "-b", "at-owners")
		}},
		{name: "a branch brought forward to the owner's work", arrange: func(t *testing.T, f *chatFixture) {
			git(t, f.repos.clone, "checkout", "-b", "owners")
			f.commit(f.repos.clone, "owners.txt", "the owner's")
			git(t, f.dir, "checkout", "-b", "forward")
			git(t, f.dir, "merge", "owners")
		}},
		{name: "a commit that was undone", want: tasks.HostWork{Unnamed: true},
			arrange: func(t *testing.T, f *chatFixture) {
				f.commit(f.dir, "made.txt", "made")
				git(t, f.dir, "reset", "--hard", "origin/main")
			}},
		{name: "a rebased branch", want: tasks.HostWork{Made: []string{"feature"}},
			arrange: func(t *testing.T, f *chatFixture) {
				git(t, f.dir, "checkout", "-b", "feature")
				f.commit(f.dir, "made.txt", "made")
				f.repos.push("base.txt", "the base moved")
				git(t, f.dir, "fetch", "origin")
				git(t, f.dir, "rebase", "origin/main")
			}},
		{name: "a worktree inside the folder", want: tasks.HostWork{Made: []string{"inner"}},
			arrange: func(t *testing.T, f *chatFixture) {
				inner := filepath.Join(f.dir, "inner")
				git(t, f.dir, "worktree", "add", "-b", "inner", inner)
				f.commit(inner, "made.txt", "made")
			}},
		{name: "a commit whose subject reads like a checkout", want: tasks.HostWork{Made: []string{"feature"}},
			arrange: func(t *testing.T, f *chatFixture) {
				git(t, f.dir, "checkout", "-b", "feature")
				git(t, f.dir, "commit", "--allow-empty", "-m", "checkout: moving from feature to main")
			}},
	}
	for _, test := range cases {
		t.Run(test.name, func(t *testing.T) {
			f := newChatFixture(t)
			test.arrange(t, f)
			test.want.Clone = f.repos.clone

			first := f.endHostWork("task-1", false)
			f.wantGone()

			if diff := cmp.Diff(&test.want, first); diff != "" {
				t.Errorf("work (-want +got):\n%s", diff)
			}
			if diff := cmp.Diff(first, f.endHostWork("task-1", false)); diff != "" {
				t.Errorf("asked again it answered otherwise (-first +second):\n%s", diff)
			}
		})
	}
}

func TestAShelvedChatIsToldTheBranchItMade(t *testing.T) {
	f := newChatFixture(t)
	git(t, f.dir, "checkout", "-b", "feature")
	f.commit(f.dir, "made.txt", "made")
	f.resume()
	git(t, f.dir, "checkout", "-b", "second")
	f.commit(f.dir, "more.txt", "more")
	f.shelve()
	want := &tasks.HostWork{Clone: f.repos.clone, Made: []string{"second", "feature"}}

	if diff := cmp.Diff(want, f.endHostWork("task-1", false)); diff != "" {
		t.Errorf("work (-want +got):\n%s", diff)
	}
}

func TestAChatIsNotToldABranchThatIsGone(t *testing.T) {
	f := newChatFixture(t)
	git(t, f.dir, "checkout", "-b", "feature")
	f.commit(f.dir, "made.txt", "made")
	f.shelve()
	git(t, f.repos.clone, "branch", "-D", "feature")

	got := f.endHostWork("task-1", false)

	if want := (tasks.HostWork{Clone: f.repos.clone, Unnamed: true}); got == nil || cmp.Diff(want, *got) != "" {
		t.Errorf("work = %+v, want %+v", got, want)
	}
}

func TestAChatWithNoReflogIsNotToldItHadNothing(t *testing.T) {
	r := newRepos(t)
	r.record("session-1", "owner/repo", r.clone)
	git(t, r.clone, "config", "core.logAllRefUpdates", "false")
	f := &chatFixture{t: t, repos: r, workspaces: r.workspaces(gitHubURL)}
	f.dir = f.prepare("task-1")
	git(t, f.dir, "checkout", "-b", "feature")
	f.commit(f.dir, "made.txt", "made")

	got := f.endHostWork("task-1", false)

	if want := (tasks.HostWork{Clone: r.clone, Unnamed: true}); got == nil || cmp.Diff(want, *got) != "" {
		t.Errorf("work = %+v, want %+v", got, want)
	}
}

func TestAnEndedChatsMessageNamesWhereItsWorkIs(t *testing.T) {
	long := strings.Repeat("x", 200)
	many := []string{"first", "two", "three", "four", "five", "six"}
	cases := []struct {
		name       string
		arrange    func(t *testing.T, f *chatFixture)
		say, never []string
	}{
		{"nothing", func(*testing.T, *chatFixture) {}, []string{"There was nothing unsaved."}, []string{"branch"}},
		{"its branch and unsaved work", func(t *testing.T, f *chatFixture) {
			git(t, f.dir, "checkout", "-b", "feature")
			f.commit(f.dir, "made.txt", "made")
			f.write("draft.txt", "unfinished")
		}, []string{"on the branch dash-task/", "Commits it made are on the branch feature of"}, []string{"nothing unsaved"}},
		{"a long branch with a mark that does not show", func(t *testing.T, f *chatFixture) {
			git(t, f.dir, "checkout", "-b", "a\u202eb"+long)
			f.commit(f.dir, "made.txt", "made")
		}, []string{"the branch ab" + strings.Repeat("x", 98) + "... of"}, []string{"\u202e", "nothing unsaved"}},
		{"more branches than are listed", func(t *testing.T, f *chatFixture) {
			for _, name := range many {
				git(t, f.dir, "checkout", "-b", name, "origin/main")
				f.commit(f.dir, name+".txt", name)
			}
		}, []string{"six, five, four, three, two and others."}, []string{"first", "nothing unsaved"}},
	}
	for _, test := range cases {
		t.Run(test.name, func(t *testing.T) {
			b := newUpgradeBench(t)
			id, dir := b.hold("chat", "owner/repo")
			test.arrange(t, &chatFixture{t: t, repos: b.repos, dir: dir})

			b.start()
			got := b.waitForResult().Payload

			if got.TaskID != id || got.Failure == nil || got.Failure.Code != "host_chat_ended" {
				t.Fatalf("result = %s %+v, want %s failed with host_chat_ended", got.TaskID, got.Failure, id)
			}
			told := strings.TrimPrefix(got.Failure.Message, "This chat was started outside a container and cannot move into one, so it has ended. ")
			for _, said := range test.say {
				if !strings.Contains(told, said) {
					t.Errorf("message = %q, want it to say %q", told, said)
				}
			}
			for _, unsaid := range test.never {
				if strings.Contains(strings.ReplaceAll(told, b.repos.clone, ""), unsaid) {
					t.Errorf("message = %q, want it not to say %q", told, unsaid)
				}
			}
		})
	}
}

func TestAForgottenChatWithASharedSessionIsNotToldItHadNothing(t *testing.T) {
	f := newChatFixture(t)

	got := f.endHostWork("task-forgotten", true)

	if want := (tasks.HostWork{Clone: f.repos.clone, Unnamed: true}); got == nil || cmp.Diff(want, *got) != "" {
		t.Errorf("work = %+v, want %+v", got, want)
	}
	if _, err := exec.Command("git", "-C", f.repos.clone, "rev-parse", "--verify", "refs/heads/dash-task/task-forgotten").Output(); err == nil {
		t.Error("a branch was made for a chat the bench has nothing of")
	}
}
