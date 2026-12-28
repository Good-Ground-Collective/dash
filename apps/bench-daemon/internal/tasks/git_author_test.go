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

// hostAuthor is who a commit made on this machine now is by, or nobody when git
// refuses it.
func hostAuthor(t *testing.T, clone string) tasks.GitAuthor {
	t.Helper()

	dir := filepath.Join(t.TempDir(), "host-run")
	git(t, clone, "worktree", "add", "--detach", dir)
	if err := exec.Command("git", "-C", dir, "commit", "--allow-empty", "-m", "as a host run").Run(); err != nil {
		return tasks.GitAuthor{}
	}
	name, email, _ := strings.Cut(git(t, dir, "log", "-1", "--format=%an%x00%ae"), "\x00")
	return tasks.GitAuthor{Name: name, Email: email}
}

func TestAuthorIsWhoACommitOfAHostRunIsBy(t *testing.T) {
	cases := []struct {
		name   string
		config string
		env    map[string]string
	}{
		{name: "nothing set"},
		{name: "only a name", config: "[user]\n\tname = Only Name\n"},
		{name: "only an email", config: "[user]\n\temail = only@example.test\n"},
		{name: "nothing set and git may not make one up", config: "[user]\n\tuseConfigOnly = true\n"},
		{name: "an author of the daemon's environment", env: map[string]string{"GIT_AUTHOR_NAME": "From Env", "GIT_AUTHOR_EMAIL": "env@example.test"}},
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
			want := hostAuthor(t, f.repos.clone)

			got := f.workspaces.Author(t.Context(), "task-1")

			if want == (tasks.GitAuthor{}) && got.Email == "" {
				return
			}
			if diff := cmp.Diff(want, got); diff != "" {
				t.Errorf("Author() (-a commit on the host +got):\n%s", diff)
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
