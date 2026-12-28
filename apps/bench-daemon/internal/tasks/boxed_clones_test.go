package tasks_test

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
)

// watchedGit keeps the folder each git ran in.
type watchedGit struct {
	tasks.GitRunner

	ran *[]string
}

func (w watchedGit) Capture(ctx context.Context, env []string, program string, args ...string) ([]byte, []byte, error) {
	if at := slices.Index(args, "-C"); at >= 0 {
		*w.ran = append(*w.ran, args[at+1])
	}
	return w.GitRunner.Capture(ctx, env, program, args...)
}

func TestNoGitRunsInABoxedFolderWhenLookingForClones(t *testing.T) {
	cases := map[string]func(t *testing.T, r *repos, boxed string) (named string){
		"the folder": func(_ *testing.T, r *repos, boxed string) string {
			return r.cloneInto(boxed)
		},
		"a folder inside it": func(_ *testing.T, r *repos, boxed string) string {
			return r.cloneInto(filepath.Join(boxed, "inner"))
		},
		"a link into it": func(t *testing.T, r *repos, boxed string) string {
			inner := r.cloneInto(filepath.Join(boxed, "inner"))
			return linkTo(t, inner, filepath.Join(filepath.Dir(r.clone), "link"))
		},
		"a link in it to a clone outside": func(t *testing.T, r *repos, boxed string) string {
			if err := os.MkdirAll(boxed, 0o700); err != nil {
				t.Fatal(err)
			}
			return linkTo(t, r.clone, filepath.Join(boxed, "link"))
		},
		"a worktree outside of a clone inside it": func(t *testing.T, r *repos, boxed string) string {
			inner := r.cloneInto(filepath.Join(boxed, "inner"))
			outside := filepath.Join(filepath.Dir(r.clone), "outside")
			git(t, inner, "worktree", "add", "--quiet", "--detach", outside)
			return outside
		},
		"the folder in another case": func(t *testing.T, r *repos, boxed string) string {
			r.cloneInto(boxed)
			spelled := filepath.Join(filepath.Dir(r.root), "TASKS", strings.ToUpper(filepath.Base(boxed)))
			if _, err := os.Stat(spelled); err != nil {
				t.Skip("this file system tells names of another case apart")
			}
			return spelled
		},
	}
	callers := map[string]func(t *testing.T, r *repos, workspaces *tasks.GitWorkspaces, named string){
		"seeing clones": func(t *testing.T, r *repos, workspaces *tasks.GitWorkspaces, named string) {
			r.record("session-1", "owner/repo", named)

			r.see(workspaces)

			if got := r.storedClones(); len(got) != 0 {
				t.Errorf("clones.json = %v, want nothing remembered", got)
			}
		},
		"finding the clone of a mission": func(t *testing.T, r *repos, workspaces *tasks.GitWorkspaces, named string) {
			r.record("session-1", "owner/repo", named)

			_, err := workspaces.Prepare(t.Context(), assignment("task-1", ptr("owner/repo")))

			if !errors.Is(err, tasks.ErrNoClone) {
				t.Errorf("Prepare() error = %v, want ErrNoClone", err)
			}
		},
		"finding a remembered clone": func(t *testing.T, r *repos, workspaces *tasks.GitWorkspaces, named string) {
			r.storeClones(fmt.Sprintf(`{"clones":[{"clone":%q,"repository":"owner/repo"}]}`, named))

			_, err := workspaces.Prepare(t.Context(), assignment("task-1", ptr("owner/repo")))

			if !errors.Is(err, tasks.ErrNoClone) {
				t.Errorf("Prepare() error = %v, want ErrNoClone", err)
			}
		},
	}
	for name, place := range cases {
		for caller, look := range callers {
			t.Run(name+"/"+caller, func(t *testing.T) {
				r := newRepos(t)
				if err := os.MkdirAll(r.root, 0o700); err != nil {
					t.Fatal(err)
				}
				boxed := filepath.Join(r.root, "task-0.boxed-abc")
				named := place(t, r, boxed)
				workspaces := r.restartedWorkspaces()
				var ran []string
				workspaces.Git = watchedGit{GitRunner: workspaces.Git, ran: &ran}

				look(t, r, workspaces, named)

				isOutside := strings.HasPrefix(name, "a worktree outside")
				for _, dir := range ran {
					if strings.Contains(strings.ToLower(dir), ".boxed-") || (dir == named && !isOutside) {
						t.Errorf("git ran in %s", dir)
					}
				}
			})
		}
	}
}

func TestTheCloneOfAHostTasksFolderIsStillFound(t *testing.T) {
	r := newRepos(t)
	if err := os.MkdirAll(r.root, 0o700); err != nil {
		t.Fatal(err)
	}
	worktree := filepath.Join(r.root, "task-0")
	git(t, r.clone, "worktree", "add", "--quiet", "--detach", worktree)
	r.record("session-1", "owner/repo", worktree)

	if got := r.preparedIn(r.restartedWorkspaces(), "task-1", "owner/repo"); got != r.clone {
		t.Errorf("clone = %s, want %s", got, r.clone)
	}
}
