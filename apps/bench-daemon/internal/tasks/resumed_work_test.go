package tasks_test

import (
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/google/go-cmp/cmp"
	"github.com/google/go-cmp/cmp/cmpopts"
)

const (
	benchEmail    = "bench@dash.invalid"
	originMain    = "refs/remotes/origin/main"
	sealedPrefix  = "sealed:"
	unsealable    = "unsealable"
	postCheckout  = "post-checkout"
	restoringMark = "restoring"
)

// sealer is a clean and smudge filter that works as git-crypt does: what it
// stores is prefixed and scrambled, and what is not stored so passes through.
// It cannot smudge a file that holds the word unsealable.
const sealer = `#!/bin/sh
content=$(cat; printf x)
content=${content%x}
case "$1 $content" in
"clean sealed:"*) printf '%s' "$content" ;;
clean*) printf 'sealed:'; printf '%s' "$content" | tr a-z n-za-m ;;
"smudge sealed:"*) printf '%s' "${content#sealed:}" | tr a-z n-za-m ;;
*unsealable*) echo "cannot smudge this" >&2; exit 1 ;;
*) printf '%s' "$content" ;;
esac
`

// newSealedChat is a chat in a repository that stores each *.secret file
// through sealer, and has touched.secret and untouched.secret.
func newSealedChat(t *testing.T) *chatFixture {
	t.Helper()

	r := newRepos(t)
	program := filepath.Join(t.TempDir(), "sealer")
	writeFile(t, program, sealer)
	if err := os.Chmod(program, 0o700); err != nil {
		t.Fatal(err)
	}
	for _, setting := range [][2]string{
		{"filter.seal.clean", program + " clean"}, {"filter.seal.smudge", program + " smudge"}, {"filter.seal.required", "true"},
	} {
		git(t, r.pusher, "config", "--global", setting[0], setting[1])
	}
	r.push(".gitattributes", "*.secret filter=seal\n")
	r.push("touched.secret", "plain touched")
	r.push("untouched.secret", "plain untouched")
	return newChatIn(t, r)
}

func newChatIn(t *testing.T, r *repos) *chatFixture {
	t.Helper()

	r.record("session-1", "owner/repo", r.clone)
	f := &chatFixture{t: t, repos: r, workspaces: r.workspaces(gitHubURL)}
	f.dir = f.prepare("task-1")
	return f
}

// resume saves the chat's work, removes its folder and makes it again.
func (f *chatFixture) resume() {
	f.t.Helper()

	f.shelve()
	f.dir = f.prepare("task-1")
}

// contents describes every file, link and empty folder below dir.
func contents(t *testing.T, dir string) map[string]string {
	t.Helper()

	found := map[string]string{}
	err := filepath.WalkDir(dir, func(path string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		name, err := filepath.Rel(dir, path)
		if err != nil || name == "." || name == ".git" {
			return err
		}
		info, err := entry.Info()
		if err != nil {
			return err
		}
		switch {
		case info.IsDir():
			below, err := os.ReadDir(path)
			if len(below) == 0 {
				found[name] = "empty folder"
			}
			return err
		case info.Mode()&fs.ModeSymlink != 0:
			target, err := os.Readlink(path)
			found[name] = "link to " + target
			return err
		}
		content, err := os.ReadFile(path)
		found[name] = fmt.Sprintf("executable %v: %s", info.Mode()&0o100 != 0, content)
		return err
	})
	if err != nil {
		t.Fatal(err)
	}
	return found
}

func allRefs(t *testing.T, dir string) string {
	t.Helper()
	return git(t, dir, "for-each-ref", "--format=%(refname) %(objectname)")
}

func (f *chatFixture) wantNoBenchCommit(dir, revision string) {
	f.t.Helper()

	if committers := git(f.t, dir, "log", "--format=%ce", revision); strings.Contains(committers, benchEmail) {
		f.t.Errorf("a commit of the bench is in the history of %s in %s", revision, dir)
	}
}

// wantResumedAt checks that the folder is at commit, with nothing staged and no
// commit of the bench below it.
func (f *chatFixture) wantResumedAt(commit string) {
	f.t.Helper()

	if got, want := git(f.t, f.dir, "rev-parse", "HEAD"), git(f.t, f.repos.clone, "rev-parse", commit); got != want {
		f.t.Errorf("resumed at %s, want %s", got, want)
	}
	f.wantNoBenchCommit(f.dir, "HEAD")
}

func TestGitWorkspacesPublishesNoUnfilteredContentAfterAResume(t *testing.T) {
	cases := []struct {
		name string
		// work runs in the resumed folder before the push.
		work func(t *testing.T, f *chatFixture)
		// want is what the pushed commit stores of touched.secret, scrambled.
		want string
	}{
		{name: "git add -A", want: "cynva punatrq", work: func(t *testing.T, f *chatFixture) {
			git(t, f.dir, "add", "-A")
			git(t, f.dir, "commit", "-m", "everything")
		}},
		{name: "git commit -a", want: "cynva punatrq", work: func(t *testing.T, f *chatFixture) {
			git(t, f.dir, "commit", "-a", "-m", "all tracked")
		}},
		{name: "adding only another file", want: "cynva gbhpurq", work: func(t *testing.T, f *chatFixture) {
			f.commit(f.dir, "other", "other")
		}},
		{name: "changing the file again", want: "cynva ntnva", work: func(t *testing.T, f *chatFixture) {
			f.write("touched.secret", "plain again")
			git(t, f.dir, "commit", "-a", "-m", "all tracked")
		}},
		{name: "committing on two resumes", want: "cynva punatrq", work: func(t *testing.T, f *chatFixture) {
			f.commit(f.dir, "other", "other")
			f.resume()
			git(t, f.dir, "add", "-A")
			git(t, f.dir, "commit", "-m", "everything")
		}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			f := newSealedChat(t)
			f.write("touched.secret", "plain changed")
			f.write("new.secret", "plain new")
			f.write("untouched.secret", "plain untouched")
			f.shelve()
			for _, name := range []string{"touched.secret", "untouched.secret"} {
				if got := printed(t, f.repos.clone, "cat-file", "blob", savedRef+":"+name); !strings.HasPrefix(got, "plain") {
					t.Fatalf("%s was saved as %q, want it unfiltered or this test shows nothing", name, got)
				}
			}
			f.dir = f.prepare("task-1")
			want := map[string]string{"touched.secret": "plain changed", "new.secret": "plain new", "untouched.secret": "plain untouched"}
			for name, content := range want {
				if got, err := os.ReadFile(filepath.Join(f.dir, name)); err != nil || string(got) != content {
					t.Errorf("%s in the resumed folder = %q, %v; want %q", name, got, err, content)
				}
			}

			tc.work(t, f)
			git(t, f.dir, "push", "origin", "HEAD:refs/heads/work")

			wantUnseen(t, f.repos.origin, "plain")
			for commit := range strings.FieldsSeq(git(t, f.repos.origin, "rev-list", "--all")) {
				for path := range strings.FieldsSeq(git(t, f.repos.origin, "ls-tree", "-r", "--name-only", commit)) {
					if !strings.HasSuffix(path, ".secret") {
						continue
					}
					if got := printed(t, f.repos.origin, "cat-file", "blob", commit+":"+path); !strings.HasPrefix(got, sealedPrefix) {
						t.Errorf("the origin holds %s:%s as %q", commit, path, got)
					}
				}
			}
			if got := printed(t, f.repos.origin, "cat-file", "blob", "work:touched.secret"); got != sealedPrefix+tc.want {
				t.Errorf("touched.secret on the origin = %q, want %q", got, sealedPrefix+tc.want)
			}
			f.wantNoBenchCommit(f.repos.origin, "work")
		})
	}
}

func TestGitWorkspacesSmudgesAFileThatWasSavedFiltered(t *testing.T) {
	f := newSealedChat(t)
	f.write("new.secret", sealedPrefix+"cynva")

	f.resume()

	if got, err := os.ReadFile(filepath.Join(f.dir, "new.secret")); err != nil || string(got) != "plain" {
		t.Errorf("new.secret = %q, %v; want it smudged", got, err)
	}
}

func remove(t *testing.T, f *chatFixture, name string) {
	t.Helper()
	removeAll(t, filepath.Join(f.dir, name))
}

func link(t *testing.T, f *chatFixture, target, name string) {
	t.Helper()

	remove(t, f, name)
	if err := os.Symlink(target, filepath.Join(f.dir, name)); err != nil {
		t.Fatal(err)
	}
}

func TestGitWorkspacesBringsEveryKindOfChangeBackOnAResume(t *testing.T) {
	odd := []string{" lead", "trail ", "new\nline", "tab\there", ":(top)x", ":!y", "*", "[a]", "-x", "ünï", `"quoted"`, `back\slash`, "a,b"}
	cases := []struct {
		name   string
		change func(t *testing.T, f *chatFixture)
	}{
		{name: "an edit", change: func(_ *testing.T, f *chatFixture) { f.write("first.txt", "changed") }},
		{name: "a same-size edit", change: func(_ *testing.T, f *chatFixture) { f.write("first.txt", "two") }},
		{name: "a deletion", change: func(t *testing.T, f *chatFixture) { remove(t, f, "first.txt") }},
		{name: "a deleted folder", change: func(t *testing.T, f *chatFixture) { remove(t, f, "lib") }},
		{name: "new files", change: func(_ *testing.T, f *chatFixture) {
			f.write("new", "new")
			f.write("deep/er/new", "new")
			f.write("lib/new", "")
		}},
		{name: "a mode", change: func(t *testing.T, f *chatFixture) {
			if err := os.Chmod(filepath.Join(f.dir, "first.txt"), 0o755); err != nil {
				t.Fatal(err)
			}
		}},
		{name: "a new link", change: func(t *testing.T, f *chatFixture) { link(t, f, "nowhere", "new") }},
		{name: "a link to elsewhere", change: func(t *testing.T, f *chatFixture) { link(t, f, "lib", "link") }},
		{name: "a file that became a link", change: func(t *testing.T, f *chatFixture) { link(t, f, "lib/a", "first.txt") }},
		{name: "a link that became a file", change: func(t *testing.T, f *chatFixture) {
			remove(t, f, "link")
			f.write("link", "no link")
		}},
		{name: "a file that became a folder", change: func(t *testing.T, f *chatFixture) {
			remove(t, f, "first.txt")
			f.write("first.txt/in/side", "inside")
		}},
		{name: "a folder that became a file", change: func(t *testing.T, f *chatFixture) {
			remove(t, f, "lib")
			f.write("lib", "a file")
		}},
		{name: "a folder that became a link", change: func(t *testing.T, f *chatFixture) { link(t, f, "..", "lib") }},
		{name: "a link that became a folder", change: func(t *testing.T, f *chatFixture) {
			remove(t, f, "link")
			f.write("link/inside", "inside")
		}},
		{name: "odd names", change: func(t *testing.T, f *chatFixture) {
			for _, name := range odd {
				f.write("new/"+name, "new")
				f.write(name, "new")
				f.write("odd/"+name, "changed")
			}
			remove(t, f, "odd/"+odd[2])
			remove(t, f, "odd/"+odd[4])
		}},
		{name: "many files", change: func(_ *testing.T, f *chatFixture) {
			for i := range 2000 {
				f.write(fmt.Sprintf("many/%s-%04d", strings.Repeat("n", 200), i), "many")
			}
		}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			r := newRepos(t)
			for _, name := range append([]string{"lib/a", "lib/deep/b"}, prefixed("odd/", odd)...) {
				writeFile(t, filepath.Join(r.pusher, name), "one")
			}
			if err := os.Symlink("first.txt", filepath.Join(r.pusher, "link")); err != nil {
				t.Fatal(err)
			}
			git(t, r.pusher, "add", "-A")
			r.push("last", "last")
			f := newChatIn(t, r)
			tc.change(t, f)
			before := contents(t, f.dir)

			f.resume()

			if diff := cmp.Diff(before, contents(t, f.dir)); diff != "" {
				t.Errorf("files of the resumed folder (-saved +resumed):\n%s", diff)
			}
			f.wantResumedAt(originMain)
			if staged := git(t, f.dir, "diff", "--cached", "--name-status"); staged != "" {
				t.Errorf("staged after the resume = %q, want nothing", staged)
			}
			if git(t, f.dir, "status", "--porcelain") == "" {
				t.Error("the resumed folder shows no change")
			}
			refs := allRefs(t, r.clone)
			f.shelve()
			if diff := cmp.Diff(refs, allRefs(t, r.clone)); diff != "" {
				t.Errorf("refs after releasing the resumed folder untouched (-before +after):\n%s", diff)
			}
		})
	}
}

func prefixed(prefix string, names []string) []string {
	var full []string
	for _, name := range names {
		full = append(full, prefix+name)
	}
	return full
}

func TestGitWorkspacesResumesFromTheLastOrdinaryCommit(t *testing.T) {
	cases := []struct {
		name string
		// work leaves the chat's work and answers the commit to resume at.
		work func(t *testing.T, f *chatFixture) string
		// changed are the files that come back uncommitted, as git status lists
		// them.
		changed []string
	}{
		{name: "the task's own commit at the tip", work: func(_ *testing.T, f *chatFixture) string {
			return f.commit(f.dir, "work", "work")
		}},
		{name: "changes on top of the task's own commit", changed: []string{" M first.txt"}, work: func(_ *testing.T, f *chatFixture) string {
			commit := f.commit(f.dir, "work", "work")
			f.write("first.txt", "changed")
			return commit
		}},
		{name: "a saved commit on top of a saved commit", changed: []string{" M first.txt", "?? more"}, work: func(t *testing.T, f *chatFixture) string {
			f.write("first.txt", "changed")
			f.resume()
			git(t, f.dir, "checkout", "--force", "--detach", savedRef)
			f.write("more", "more")
			return originMain
		}},
		{name: "the task's own commit on top of a saved commit", changed: []string{" M first.txt", "?? more"}, work: func(t *testing.T, f *chatFixture) string {
			f.write("first.txt", "changed")
			f.resume()
			git(t, f.dir, "checkout", "--force", "--detach", savedRef)
			f.commit(f.dir, "more", "more")
			return originMain
		}},
		{name: "a saved commit the task merged", changed: []string{" M first.txt", "?? more"}, work: func(t *testing.T, f *chatFixture) string {
			f.write("first.txt", "changed")
			f.resume()
			git(t, f.dir, "checkout", "--force", "--detach")
			commit := f.commit(f.dir, "own", "own")
			git(t, f.dir, "merge", "--no-ff", "-m", "merge the saved work", savedRef)
			f.commit(f.dir, "more", "more")
			return commit
		}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			f := newChatFixture(t)
			want := git(t, f.repos.clone, "rev-parse", tc.work(t, f))
			before := contents(t, f.dir)

			f.shelve()
			tip := git(t, f.repos.clone, "rev-parse", savedRef)
			f.dir = f.prepare("task-1")

			f.wantResumedAt(want)
			if diff := cmp.Diff(before, contents(t, f.dir)); diff != "" {
				t.Errorf("files of the resumed folder (-saved +resumed):\n%s", diff)
			}
			var changed []string
			if status := printed(t, f.dir, "status", "--porcelain"); status != "" {
				changed = strings.Split(strings.TrimSuffix(status, "\n"), "\n")
			}
			if diff := cmp.Diff(tc.changed, changed, cmpopts.EquateEmpty()); diff != "" {
				t.Errorf("git status of the resumed folder (-want +got):\n%s", diff)
			}
			if got := git(t, f.repos.clone, "rev-parse", savedRef); got != tip {
				t.Errorf("the saved branch moved from %s to %s", tip, got)
			}
			f.shelve()
			if !f.reached(tip) {
				t.Errorf("no branch reaches %s after the next save", tip)
			}
		})
	}
}

func TestGitWorkspacesResumesWhenTheClonesRecordOfTheDefaultBranchIsStale(t *testing.T) {
	f := newChatFixture(t)
	f.write("first.txt", "changed")
	f.shelve()
	git(t, f.repos.clone, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/renamed-since")

	f.dir = f.prepare("task-1")

	f.wantResumedAt(originMain)
	if got, err := os.ReadFile(filepath.Join(f.dir, "first.txt")); err != nil || string(got) != "changed" {
		t.Errorf("first.txt = %q, %v; want the saved change", got, err)
	}
}

func TestGitWorkspacesResumesWorkSavedBeforeAFirstCommitOnTheDefaultBranch(t *testing.T) {
	f := newChatFixture(t)
	git(t, f.dir, "checkout", "--orphan", "fresh")
	git(t, f.dir, "rm", "-rf", ".")
	f.write("unpushed.txt", unpushed)
	before := contents(t, f.dir)
	f.shelve()
	first := git(t, f.repos.clone, "rev-parse", savedRef)

	f.dir = f.prepare("task-1")

	f.wantResumedAt(originMain)
	if diff := cmp.Diff(before, contents(t, f.dir)); diff != "" {
		t.Errorf("files of the resumed folder (-saved +resumed):\n%s", diff)
	}
	f.shelve()
	if diff := cmp.Diff(map[string]string{"unpushed.txt": unpushed}, f.saved()); diff != "" {
		t.Errorf("saved files after the next save (-want +got):\n%s", diff)
	}
	if !f.reached(first) {
		t.Errorf("no branch reaches the first save, %s", first)
	}
}

func TestGitWorkspacesBringsSubmodulePointersBackInTheIndex(t *testing.T) {
	const pointer, moved = "1111111111111111111111111111111111111111", "2222222222222222222222222222222222222222"
	point := func(t *testing.T, dir, commit, path string) {
		git(t, dir, "update-index", "--add", "--replace", "--cacheinfo", "160000,"+commit+","+path)
		if err := os.MkdirAll(filepath.Join(dir, path), 0o700); err != nil {
			t.Fatal(err)
		}
	}
	cases := []struct {
		name   string
		change func(t *testing.T, f *chatFixture)
		// staged is what the index has that the last commit has not.
		staged string
	}{
		{name: "changed", staged: "M\tmodule", change: func(t *testing.T, f *chatFixture) { point(t, f.dir, moved, "module") }},
		{name: "new", staged: "A\tlibs/other", change: func(t *testing.T, f *chatFixture) { point(t, f.dir, moved, "libs/other") }},
		{name: "removed", staged: "D\tmodule", change: func(t *testing.T, f *chatFixture) {
			git(t, f.dir, "rm", "--cached", "module")
			remove(t, f, "module")
		}},
		{name: "become a file", change: func(t *testing.T, f *chatFixture) {
			remove(t, f, "module")
			f.write("module", "a file")
		}},
		{name: "become a folder", staged: "D\tmodule", change: func(t *testing.T, f *chatFixture) {
			git(t, f.dir, "rm", "--cached", "module")
			f.write("module/inside", "inside")
		}},
		{name: "in place of a file", staged: "T\tfirst.txt", change: func(t *testing.T, f *chatFixture) {
			remove(t, f, "first.txt")
			point(t, f.dir, moved, "first.txt")
		}},
		{name: "in place of a folder", staged: "A\tlib\nD\tlib/a", change: func(t *testing.T, f *chatFixture) {
			remove(t, f, "lib")
			point(t, f.dir, moved, "lib")
		}},
		{name: "changed beside an edited file", staged: "M\tmodule", change: func(t *testing.T, f *chatFixture) {
			point(t, f.dir, moved, "module")
			f.write("first.txt", "changed")
		}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			r := newRepos(t)
			writeFile(t, filepath.Join(r.pusher, ".gitmodules"), "[submodule \"module\"]\n\tpath = module\n\turl = ./module\n\tignore = all\n")
			writeFile(t, filepath.Join(r.pusher, "lib", "a"), "one")
			git(t, r.pusher, "add", "-A")
			point(t, r.pusher, pointer, "module")
			r.push("last", "last")
			f := newChatIn(t, r)
			tc.change(t, f)
			before := contents(t, f.dir)

			f.resume()

			if diff := cmp.Diff(before, contents(t, f.dir)); diff != "" {
				t.Errorf("files of the resumed folder (-saved +resumed):\n%s", diff)
			}
			f.wantResumedAt(originMain)
			if got := git(t, f.dir, "diff", "--cached", "--no-renames", "--ignore-submodules=none", "--name-status"); got != tc.staged {
				t.Errorf("staged after the resume = %q, want %q", got, tc.staged)
			}
			refs := allRefs(t, r.clone)
			f.shelve()
			if diff := cmp.Diff(refs, allRefs(t, r.clone)); diff != "" {
				t.Errorf("refs after releasing the resumed folder untouched (-before +after):\n%s", diff)
			}
		})
	}
}

func TestGitWorkspacesBringsChangesOfFilesASparseCheckoutLeavesOutBack(t *testing.T) {
	for _, patterns := range [][]string{{"--cone", "kept"}, {"--no-cone", "/kept/"}} {
		t.Run(patterns[0], func(t *testing.T) {
			r := newRepos(t)
			for _, name := range []string{"kept/file", "out/edited", "out/deleted", "out/untouched"} {
				writeFile(t, filepath.Join(r.pusher, name), "one")
			}
			git(t, r.pusher, "add", "-A")
			r.push("last", "last")
			git(t, r.clone, "pull")
			git(t, r.clone, append([]string{"sparse-checkout", "set"}, patterns...)...)
			f := newChatIn(t, r)
			if _, err := os.Lstat(filepath.Join(f.dir, "out")); err == nil {
				t.Fatal("the worktree is not sparse, so this test shows nothing")
			}
			git(t, f.dir, "update-index", "--no-skip-worktree", "out/deleted")
			f.write("out/edited", "changed")
			f.write("out/new", "new")
			f.write("kept/file", "changed")
			before := contents(t, f.dir)

			f.resume()

			if diff := cmp.Diff(before, contents(t, f.dir)); diff != "" {
				t.Errorf("files of the resumed folder (-saved +resumed):\n%s", diff)
			}
			want := " M kept/file\n D out/deleted\n M out/edited\n?? out/new\n"
			if diff := cmp.Diff(want, printed(t, f.dir, "status", "--porcelain")); diff != "" {
				t.Errorf("git status of the resumed folder (-want +got):\n%s", diff)
			}
			refs := allRefs(t, r.clone)
			f.shelve()
			if diff := cmp.Diff(refs, allRefs(t, r.clone)); diff != "" {
				t.Errorf("refs after releasing the resumed folder untouched (-before +after):\n%s", diff)
			}
		})
	}
}

func TestGitWorkspacesLosesNothingInTheSaveAfterAResume(t *testing.T) {
	f := newChatFixture(t)
	f.write(".gitignore", "*.env\n")
	f.write("forced.env", "forced")
	git(t, f.dir, "add", "-f", "forced.env")
	f.write("work", "first")
	f.resume()
	first := git(t, f.repos.clone, "rev-parse", savedRef)

	f.write("forced.env", "forced, then changed")
	f.write("work", "second")
	f.resume()

	want := map[string]string{".gitignore": "*.env\n", "forced.env": "forced, then changed", "work": "second"}
	if diff := cmp.Diff(want, f.saved()); diff != "" {
		t.Errorf("saved files after more work (-want +got):\n%s", diff)
	}
	if !f.reached(first) {
		t.Errorf("no branch reaches the first save, %s", first)
	}

	second := git(t, f.repos.clone, "rev-parse", savedRef)
	git(t, f.dir, "add", "-A")
	git(t, f.dir, "commit", "-m", "finished")
	git(t, f.dir, "push", "origin", "HEAD:refs/heads/work")
	pushed := git(t, f.dir, "rev-parse", "HEAD")
	f.shelve()

	if diff := cmp.Diff(want, filesOf(t, f.repos.clone, pushed)); diff != "" {
		t.Errorf("pushed files (-want +got):\n%s", diff)
	}
	for _, commit := range []string{first, second} {
		if !f.reached(commit) {
			t.Errorf("no branch reaches the earlier save %s once the work is pushed", commit)
		}
	}
	if got := git(t, f.repos.clone, "for-each-ref", "refs/heads/"+savedRef); got != "" {
		t.Errorf("saved branch = %q, want none once the work is pushed", got)
	}
}

func TestGitWorkspacesBringsBackTheFilesOfAnUnfinishedMergeButNotTheMerge(t *testing.T) {
	f := newChatFixture(t)
	f.conflict("first.txt")
	theirs := git(t, f.dir, "rev-parse", "MERGE_HEAD")
	ours := git(t, f.dir, "rev-parse", "HEAD")
	git(t, f.dir, "branch", "-D", "other")
	before := contents(t, f.dir)

	f.resume()

	f.wantResumedAt(ours)
	if diff := cmp.Diff(before, contents(t, f.dir)); diff != "" {
		t.Errorf("files of the resumed folder (-saved +resumed):\n%s", diff)
	}
	if got := git(t, f.dir, "diff", "--name-only", "--diff-filter=U"); got != "" {
		t.Errorf("conflicts after the resume = %q, want none", got)
	}
	f.shelve()
	if !f.reached(theirs) {
		t.Errorf("no branch reaches %s, the other side of the merge", theirs)
	}
}

func TestGitWorkspacesMakesNoFolderWhenTheSavedWorkCannotBeBroughtBack(t *testing.T) {
	f := newSealedChat(t)
	f.write("new.secret", unsealable)
	f.write("other", "other")
	f.shelve()
	tip := git(t, f.repos.clone, "rev-parse", savedRef)

	dir, err := f.workspaces.Prepare(t.Context(), chatAssignment("task-1"))

	if err == nil || !strings.Contains(err.Error(), savedRef) || !strings.Contains(err.Error(), "cannot smudge this") {
		t.Errorf("Prepare() = %q, %v; want an error naming %s and why", dir, err, savedRef)
	}
	f.wantGone()
	if got := git(t, f.repos.clone, "rev-parse", savedRef); got != tip {
		t.Errorf("the saved branch moved from %s to %s", tip, got)
	}
	if diff := cmp.Diff([]string{f.repos.clone}, f.repos.worktrees()); diff != "" {
		t.Errorf("worktree list (-want +got):\n%s", diff)
	}
	if entries := ledgerEntries(t, f.repos.root); len(entries) != 1 || !entries[0].Disposable {
		t.Errorf("ledger = %+v, want the chat kept, with a disposable folder", entries)
	}

	git(t, f.repos.clone, "config", "--global", "filter.seal.smudge", "cat")
	f.dir = f.prepare("task-1")
	if got, err := os.ReadFile(filepath.Join(f.dir, "new.secret")); err != nil || string(got) != unsealable {
		t.Errorf("new.secret on the next try = %q, %v", got, err)
	}
}

func TestGitWorkspacesRunsNoHookWhileItBringsSavedWorkBack(t *testing.T) {
	f := newChatFixture(t)
	f.write("first.txt", "changed")
	f.shelve()
	hooks, ran := t.TempDir(), t.TempDir()
	script := "#!/bin/sh\n[ \"$3\" = 1 ] && exit 0\ntouch " + filepath.Join(ran, restoringMark) + "\nexit 1\n"
	writeFile(t, filepath.Join(hooks, postCheckout), script)
	if err := os.Chmod(filepath.Join(hooks, postCheckout), 0o700); err != nil {
		t.Fatal(err)
	}
	git(t, f.repos.clone, "config", "core.hooksPath", hooks)
	git(t, f.repos.clone, "config", "hook.restoring.command", filepath.Join(hooks, postCheckout))
	git(t, f.repos.clone, "config", "hook.restoring.event", postCheckout)

	f.dir = f.prepare("task-1")

	if got, err := os.ReadFile(filepath.Join(f.dir, "first.txt")); err != nil || string(got) != "changed" {
		t.Errorf("first.txt = %q, %v; want the saved change", got, err)
	}
	if _, err := os.Lstat(filepath.Join(ran, restoringMark)); err == nil {
		t.Error("the hook of the clone ran while the saved work was brought back")
	}
}
