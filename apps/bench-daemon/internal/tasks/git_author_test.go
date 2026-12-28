package tasks_test

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
)

// hostAuthor is who a commit made on this machine now is by, and false when git
// refuses it.
func hostAuthor(t *testing.T, clone string) (tasks.GitAuthor, bool) {
	t.Helper()

	dir := filepath.Join(t.TempDir(), "host-run")
	git(t, clone, "worktree", "add", "--detach", dir)
	if err := exec.Command("git", "-C", dir, "commit", "--allow-empty", "-m", "as a host run").Run(); err != nil {
		return tasks.GitAuthor{}, false
	}
	name, email, _ := strings.Cut(git(t, dir, "log", "-1", "--format=%an%x00%ae"), "\x00")
	return tasks.GitAuthor{Name: name, Email: email}, true
}

// git refuses a commit it can make no name or email up for, as on a machine
// whose account has no full name. What is set is answered there all the same.
func TestAuthorIsWhoACommitOfAHostRunIsBy(t *testing.T) {
	cases := []struct {
		name   string
		config string
		env    map[string]string
		set    tasks.GitAuthor
	}{
		{name: "nothing set"},
		{name: "only a name", config: "[user]\n\tname = Only Name\n", set: tasks.GitAuthor{Name: "Only Name"}},
		{name: "only an email", config: "[user]\n\temail = only@example.test\n", set: tasks.GitAuthor{Email: "only@example.test"}},
		{name: "nothing set and git may not make one up", config: "[user]\n\tuseConfigOnly = true\n"},
		{name: "only a name and git may not make an email up", config: "[user]\n\tname = Only Name\n\tuseConfigOnly = true\n", set: tasks.GitAuthor{Name: "Only Name"}},
		{name: "only an email and git may not make a name up", config: "[user]\n\temail = only@example.test\n\tuseConfigOnly = true\n", set: tasks.GitAuthor{Email: "only@example.test"}},
		{name: "an author of the daemon's environment", env: map[string]string{"GIT_AUTHOR_NAME": "From Env", "GIT_AUTHOR_EMAIL": "env@example.test"}, set: tasks.GitAuthor{Name: "From Env", Email: "env@example.test"}},
	}
	for _, test := range cases {
		t.Run(test.name, func(t *testing.T) {
			f := newChatFixture(t)
			if err := os.WriteFile(os.Getenv("GIT_CONFIG_GLOBAL"), []byte(test.config), 0o600); err != nil {
				t.Fatal(err)
			}
			for name, value := range test.env {
				t.Setenv(name, value)
			}
			want, committed := hostAuthor(t, f.repos.clone)
			if !committed {
				want = test.set
			}

			got := f.workspaces.Author(t.Context(), "task-1")

			if diff := cmp.Diff(want, got); diff != "" {
				t.Errorf("Author() with a host commit made = %t (-want +got):\n%s", committed, diff)
			}
		})
	}
}

func TestAuthorIsNobodyWhenGitMayNotMakeOneUp(t *testing.T) {
	f := newChatFixture(t)
	if err := os.WriteFile(os.Getenv("GIT_CONFIG_GLOBAL"), []byte("[user]\n\tuseConfigOnly = true\n"), 0o600); err != nil {
		t.Fatal(err)
	}

	if got := f.workspaces.Author(t.Context(), "task-1"); got != (tasks.GitAuthor{}) {
		t.Errorf("Author() = %+v, want nobody", got)
	}
}

func TestAuthorGitMadeUpIsBoundedAndHasNoControlCharacter(t *testing.T) {
	f := newChatFixture(t)
	if err := os.WriteFile(os.Getenv("GIT_CONFIG_GLOBAL"), nil, 0o600); err != nil {
		t.Fatal(err)
	}
	t.Setenv("GIT_AUTHOR_NAME", "Zoë\tO'Neil "+strings.Repeat("z", 400))
	t.Setenv("GIT_AUTHOR_EMAIL", "zoe@example.test")

	got := f.workspaces.Author(t.Context(), "task-1")

	if len([]rune(got.Name)) != 256 || !strings.HasPrefix(got.Name, "ZoëO'Neil z") || got.Email != "zoe@example.test" {
		t.Errorf("Author() = %+v, want a name of 256 characters with no tab", got)
	}
}
