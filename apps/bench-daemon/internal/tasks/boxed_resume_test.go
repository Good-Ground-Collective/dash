package tasks_test

import (
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

const pointerNote = "A submodule was at a commit that was not staged"

var zeroID = strings.Repeat("0", 40)

// commitsOfSubmodule makes in the repository at sub two commits more that its
// remote-tracking refs have, and answers them.
func commitsOfSubmodule(t *testing.T, sub string) (second, third string) {
	t.Helper()

	at := git(t, sub, "rev-parse", "HEAD")
	var made []string
	for _, name := range []string{"second", "third"} {
		git(t, sub, "commit", "--quiet", "--allow-empty", "-m", name)
		commit := git(t, sub, "rev-parse", "HEAD")
		git(t, sub, "update-ref", "refs/remotes/origin/"+name, commit)
		made = append(made, commit)
	}
	git(t, sub, "checkout", "--quiet", "--detach", at)
	return made[0], made[1]
}

// updateIndex puts entries, as git update-index --index-info reads them, in the
// index of dir.
func updateIndex(t *testing.T, dir string, entries ...string) {
	t.Helper()

	command := exec.Command("git", "-C", dir, "update-index", "--index-info")
	command.Stdin = strings.NewReader(strings.Join(entries, "\n") + "\n")
	if printed, err := command.CombinedOutput(); err != nil {
		t.Fatalf("update the index: %v: %s", err, printed)
	}
}

// pointerIn is what the index of dir and its status say of the submodule sub.
func pointerIn(t *testing.T, dir string) string {
	t.Helper()

	staged := strings.Fields(git(t, dir, "ls-files", "-s", "sub"))
	if len(staged) > 1 {
		staged = staged[1:2]
	}
	status := exec.Command("git", "-C", dir, "status", "--porcelain", "sub")
	printed, err := status.Output()
	if err != nil {
		t.Fatal(err)
	}
	return strings.Join(staged, " ") + "|" + strings.TrimSuffix(string(printed), "\n")
}

// wantPointerSaved fails unless some tree of the saved branch has the submodule at commit.
func (f *boxedFixture) wantPointerSaved(commit string) {
	f.t.Helper()

	for _, saved := range strings.Fields(git(f.t, f.repos.clone, "rev-list", boxedBranch)) {
		if strings.Contains(git(f.t, f.repos.clone, "ls-tree", saved, "sub"), commit) {
			return
		}
	}
	f.t.Errorf("no saved commit has the submodule at %s", commit)
}

func TestBoxedSubmodulePointerComesBackOnEveryResume(t *testing.T) {
	const added = "added"
	at := func(t *testing.T, dir, commit string) {
		git(t, filepath.Join(dir, "sub"), "checkout", "--quiet", "--detach", commit)
	}
	cases := map[string]struct {
		leave  func(t *testing.T, dir, second, third string)
		want   string
		saved  string
		isTold bool
		starts string
	}{
		"moved": {
			leave: func(t *testing.T, dir, second, _ string) { at(t, dir, second) },
			want:  "second|M  sub", isTold: true,
		},
		"moved and staged": {
			leave: func(t *testing.T, dir, second, _ string) {
				at(t, dir, second)
				git(t, dir, "add", "sub")
			},
			want: "second|M  sub",
		},
		"staged, with the recorded commit checked out": {
			leave: func(t *testing.T, dir, second, _ string) {
				first := git(t, filepath.Join(dir, "sub"), "rev-parse", "HEAD")
				at(t, dir, second)
				git(t, dir, "add", "sub")
				at(t, dir, first)
			},
			want: "second|M  sub",
		},
		"staged, with a third commit checked out": {
			leave: func(t *testing.T, dir, second, third string) {
				at(t, dir, second)
				git(t, dir, "add", "sub")
				at(t, dir, third)
			},
			want: "third|M  sub", saved: "second", isTold: true,
		},
		"in conflict, with a third commit checked out": {
			leave: func(t *testing.T, dir, second, third string) {
				first := git(t, dir, "rev-parse", ":sub")
				updateIndex(t, dir, "0 "+zeroID+"\tsub", "160000 "+first+" 1\tsub", "160000 "+first+" 2\tsub", "160000 "+second+" 3\tsub")
				at(t, dir, third)
			},
			want: "third|M  sub", saved: "second", isTold: true,
		},
		"in conflict and not checked out": {
			leave: func(t *testing.T, dir, second, _ string) {
				first := git(t, dir, "rev-parse", ":sub")
				updateIndex(t, dir, "0 "+zeroID+"\tsub", "160000 "+first+" 1\tsub", "160000 "+first+" 2\tsub", "160000 "+second+" 3\tsub")
				removeAll(t, filepath.Join(dir, "sub"))
				if err := os.Mkdir(filepath.Join(dir, "sub"), 0o700); err != nil {
					t.Fatal(err)
				}
			},
			want: "first|", saved: "second",
		},
		"removed": {
			leave: func(t *testing.T, dir, _, _ string) { removeAll(t, filepath.Join(dir, "sub")) },
			want:  "first| D sub",
		},
		"staged and then removed": {
			leave: func(t *testing.T, dir, second, _ string) {
				at(t, dir, second)
				git(t, dir, "add", "sub")
				removeAll(t, filepath.Join(dir, "sub"))
			},
			want: "second|MD sub",
		},
		"removed and staged": {
			leave: func(t *testing.T, dir, _, _ string) { git(t, dir, "rm", "--quiet", "sub") },
			want:  "|D  sub",
		},
		"removed from the index alone": {
			leave: func(t *testing.T, dir, _, _ string) { git(t, dir, "rm", "--quiet", "--cached", "sub") },
			want:  "|D  sub",
		},
		"added and staged": {
			starts: added,
			leave:  func(*testing.T, string, string, string) {},
			want:   "first|A  sub",
		},
		"added": {
			starts: added,
			leave:  func(t *testing.T, dir, _, _ string) { git(t, dir, "reset", "--quiet") },
			want:   "first|A  sub", isTold: true,
		},
		"added where a file was": {
			starts: added,
			leave: func(t *testing.T, dir, _, _ string) {
				git(t, dir, "reset", "--quiet")
				file := filepath.Join(t.TempDir(), "file")
				writeFile(t, file, "staged where the submodule is")
				git(t, dir, "update-index", "--add", "--cacheinfo", "100644,"+git(t, dir, "hash-object", "-w", file)+",sub")
			},
			want: "first|A  sub", isTold: true,
		},
		"not named in .gitmodules": {
			starts: added,
			leave: func(t *testing.T, dir, _, _ string) {
				git(t, dir, "reset", "--quiet")
				writeFile(t, filepath.Join(dir, ".gitmodules"), "[submodule \"sub\"]\n\tpath = other\n")
			},
			want: "|",
		},
		"beside a .gitmodules git cannot read": {
			starts: added,
			leave: func(t *testing.T, dir, _, _ string) {
				git(t, dir, "reset", "--quiet")
				writeFile(t, filepath.Join(dir, ".gitmodules"), "<<<<<<< ours\n[submodule \"sub\"]\n\tpath = sub\n")
			},
			want: "|",
		},
	}
	for name, c := range cases {
		t.Run(name, func(t *testing.T) {
			var f *boxedFixture
			if c.starts == added {
				f = newBoxedIn(t, newRepos(t))
				git(t, f.dir, "clone", "--quiet", f.repos.origin, filepath.Join(f.dir, "sub"))
				git(t, filepath.Join(f.dir, "sub"), "remote", "set-url", "origin", networkURL)
				git(t, f.dir, "submodule", "--quiet", "add", networkURL, "sub")
			} else {
				f, _ = withSubmodule(t)
			}
			sub := filepath.Join(f.dir, "sub")
			first := git(t, sub, "rev-parse", "HEAD")
			second, third := commitsOfSubmodule(t, sub)
			c.leave(t, f.dir, second, third)
			named := strings.NewReplacer(first, "first", second, "second", third, "third")

			for _, step := range []string{"first", "second"} {
				f.shelve()
				if f.savedTip() == "" {
					t.Fatalf("the %s save left no branch", step)
				}
				if isTold := strings.Contains(f.note(), pointerNote); step == "first" && isTold != c.isTold {
					t.Errorf("note = %q, want it to tell of the pointer: %v", f.note(), c.isTold)
				}
				f.dir = f.prepareBoxed()
				if got := named.Replace(pointerIn(t, f.dir)); got != c.want {
					t.Errorf("after the %s resume the pointer is %q, want %q", step, got, c.want)
				}
			}
			if c.saved == "second" {
				f.wantPointerSaved(second)
			}
		})
	}
}

func TestBoxedStagedCommitOfASubmoduleOutlivesTheOneCheckedOut(t *testing.T) {
	f, sub := withSubmodule(t)
	second, third := commitsOfSubmodule(t, sub)
	git(t, sub, "checkout", "--quiet", "--detach", second)
	git(t, f.dir, "add", "sub")
	git(t, sub, "checkout", "--quiet", "--detach", third)
	f.resumeBoxed()
	git(t, f.dir, "reset", "--quiet")

	f.shelve()

	f.wantPointerSaved(second)
}

func TestBoxedConflictMarkersAreNotStagedAfterAResume(t *testing.T) {
	const theirs = "of one"
	cases := map[string]struct {
		leave func(t *testing.T, dir string)
		file  string
		want  string
	}{
		"both changed": {func(t *testing.T, dir string) {
			diverged(t, dir)
			gitFails(t, dir, "merge", "one")
		}, "first.txt", " M first.txt"},
		"both added": {func(t *testing.T, dir string) {
			for _, branch := range []string{"one", "two"} {
				git(t, dir, "checkout", "--quiet", "-b", branch, "origin/main")
				writeFile(t, filepath.Join(dir, "new.txt"), "of "+branch)
				git(t, dir, "add", "new.txt")
				git(t, dir, "commit", "--quiet", "-m", branch)
			}
			gitFails(t, dir, "merge", "one")
		}, "new.txt", " M new.txt"},
		"changed by one side and removed by the checked-out one": {func(t *testing.T, dir string) {
			diverged(t, dir)
			git(t, dir, "rm", "--quiet", "first.txt")
			git(t, dir, "commit", "--quiet", "-m", "removed")
			gitFails(t, dir, "merge", "one")
		}, "first.txt", "?? first.txt"},
		"an ignored file": {func(t *testing.T, dir string) {
			diverged(t, dir)
			git(t, dir, "rm", "--quiet", "first.txt")
			writeFile(t, filepath.Join(dir, ".gitignore"), "first.txt\n")
			git(t, dir, "add", ".gitignore")
			git(t, dir, "commit", "--quiet", "-m", "removed and ignored")
			gitFails(t, dir, "merge", "one")
		}, "first.txt", " A first.txt"},
		"with the file as HEAD has it": {func(t *testing.T, dir string) {
			diverged(t, dir)
			gitFails(t, dir, "merge", "one")
			writeFile(t, filepath.Join(dir, "first.txt"), "of two")
		}, "first.txt", ""},
	}
	for name, c := range cases {
		t.Run(name, func(t *testing.T) {
			f := newBoxedIn(t, newRepos(t))
			c.leave(t, f.dir)
			versions := map[string]bool{}
			for line := range strings.Lines(git(t, f.dir, "ls-files", "-u")) {
				versions[strings.Fields(line)[1]] = true
			}
			if len(versions) == 0 {
				t.Fatal("nothing is in conflict")
			}
			content := read(t, filepath.Join(f.dir, c.file))
			head := git(t, f.dir, "ls-tree", "HEAD", c.file)

			for range 2 {
				f.resumeBoxed()

				status, err := exec.Command("git", "-C", f.dir, "status", "--porcelain").Output()
				if err != nil {
					t.Fatal(err)
				}
				if got := strings.TrimSuffix(string(status), "\n"); got != c.want {
					t.Errorf("status = %q, want %q", got, c.want)
				}
				if got := read(t, filepath.Join(f.dir, c.file)); got != content {
					t.Errorf("%s = %q, want %q", c.file, got, content)
				}
				for version := range versions {
					f.wantReached(version)
					git(t, f.dir, "cat-file", "-e", version)
				}
			}

			writeFile(t, filepath.Join(f.dir, "beside.txt"), "beside")
			git(t, f.dir, "add", "beside.txt")
			git(t, f.dir, "commit", "--quiet", "-m", "a plain commit")
			if got := git(t, f.dir, "ls-tree", "HEAD", c.file); got != head {
				t.Errorf("the commit has %q, want %q", got, head)
			}
		})
	}
}

func TestBoxedFileStagedInAFolderWhereAnotherIsInConflictStaysStaged(t *testing.T) {
	f := newBoxedIn(t, newRepos(t))
	held := filepath.Join(t.TempDir(), "held")
	writeFile(t, held, "staged below the conflict")
	staged := git(t, f.dir, "hash-object", "-w", held)
	first := git(t, f.dir, "rev-parse", "HEAD:first.txt")
	updateIndex(t, f.dir, "0 "+zeroID+"\tfirst.txt", "100644 "+first+" 1\tfirst.txt", "100644 "+first+" 2\tfirst.txt", "100644 "+staged+" 0\tfirst.txt/below.txt")
	if got := git(t, f.dir, "ls-files", "-s"); strings.Count(got, "\n") != 2 {
		t.Fatalf("index = %q, want the file and the conflict", got)
	}

	f.resumeBoxed()
	f.resumeBoxed()

	if got := git(t, f.dir, "rev-parse", ":first.txt/below.txt"); got != staged {
		t.Errorf("staged file = %s, want %s", got, staged)
	}
}

// commandsIn answers the commands that the note tells the owner to run.
func (f *boxedFixture) commandsIn() []string {
	f.t.Helper()

	var commands []string
	for _, found := range regexp.MustCompile(`(?m)^  (git .+)$`).FindAllStringSubmatch(f.note(), -1) {
		commands = append(commands, found[1])
	}
	if len(commands) != 2 {
		f.t.Fatalf("the note has the commands %q, want one for the files and one for the commits", commands)
	}
	return commands
}

func TestBoxedNoteHasCommandsThatShowAllOfTheWork(t *testing.T) {
	const name = "work.txt"
	cases := map[string]struct {
		leave func(t *testing.T, dir string)
		files []string
		all   []string
	}{
		"everything staged": {func(t *testing.T, dir string) {
			writeFile(t, filepath.Join(dir, name), "in the file")
			git(t, dir, "add", name)
		}, []string{"+in the file"}, nil},
		"nothing staged": {func(t *testing.T, dir string) {
			writeFile(t, filepath.Join(dir, name), "in the file")
			writeFile(t, filepath.Join(dir, "first.txt"), "edited")
		}, []string{"+in the file", "+edited"}, nil},
		"staged and then reverted": {func(t *testing.T, dir string) {
			content := read(t, filepath.Join(dir, "first.txt"))
			writeFile(t, filepath.Join(dir, "first.txt"), "only staged")
			git(t, dir, "add", "first.txt")
			writeFile(t, filepath.Join(dir, "first.txt"), content)
		}, nil, []string{"+only staged"}},
		"staged and then edited": {func(t *testing.T, dir string) {
			writeFile(t, filepath.Join(dir, "first.txt"), "only staged")
			git(t, dir, "add", "first.txt")
			writeFile(t, filepath.Join(dir, "first.txt"), "edited")
		}, []string{"+edited"}, []string{"+only staged"}},
		"a merge under way": {func(t *testing.T, dir string) {
			diverged(t, dir)
			gitFails(t, dir, "merge", "one")
			writeFile(t, filepath.Join(dir, name), "beside the merge")
		}, []string{"+<<<<<<< HEAD", "+beside the merge"}, []string{"+of one", "+of two"}},
		"no commit yet and everything staged": {func(t *testing.T, dir string) {
			git(t, dir, "checkout", "--quiet", "--orphan", "fresh")
			writeFile(t, filepath.Join(dir, name), "in the file")
			git(t, dir, "add", name)
		}, []string{"+in the file"}, nil},
		"no commit yet, beside another branch": {func(t *testing.T, dir string) {
			git(t, dir, "checkout", "--quiet", "-b", "other")
			writeFile(t, filepath.Join(dir, name), "on the other branch")
			git(t, dir, "add", name)
			git(t, dir, "commit", "--quiet", "-m", "other")
			git(t, dir, "checkout", "--quiet", "--orphan", "fresh")
			git(t, dir, "rm", "-rfq", "--cached", ".")
		}, []string{"+on the other branch", "b/first.txt"}, nil},
		"only commits": {func(t *testing.T, dir string) {
			writeFile(t, filepath.Join(dir, name), "in a commit")
			git(t, dir, "add", name)
			git(t, dir, "commit", "--quiet", "-m", "the only commit")
		}, nil, []string{"+in a commit", "the only commit"}},
		"only an annotated tag": {func(t *testing.T, dir string) {
			git(t, dir, "tag", "-a", "noted", "-m", "said in the tag", "origin/main")
		}, nil, []string{"said in the tag", "noted"}},
		"only a tag on a file": {func(t *testing.T, dir string) {
			file := filepath.Join(t.TempDir(), "held")
			writeFile(t, file, "only a tag holds this")
			git(t, dir, "tag", "held", git(t, dir, "hash-object", "-w", file))
		}, nil, []string{"+only a tag holds this"}},
		"only a stash": {func(t *testing.T, dir string) {
			writeFile(t, filepath.Join(dir, "first.txt"), "stashed as staged")
			git(t, dir, "add", "first.txt")
			writeFile(t, filepath.Join(dir, "first.txt"), "stashed as edited")
			writeFile(t, filepath.Join(dir, name), "stashed and untracked")
			git(t, dir, "stash", "push", "--quiet", "--include-untracked", "-m", "kept aside")
		}, nil, []string{"+stashed as staged", "+stashed as edited", "+stashed and untracked", "kept aside"}},
		"a merge commit that changed more": {func(t *testing.T, dir string) {
			git(t, dir, "checkout", "--quiet", "-b", "one", "origin/main")
			git(t, dir, "commit", "--quiet", "--allow-empty", "-m", "one")
			git(t, dir, "checkout", "--quiet", "-b", "two", "origin/main")
			git(t, dir, "merge", "--quiet", "--no-ff", "--no-commit", "one")
			writeFile(t, filepath.Join(dir, name), "only in the merge")
			git(t, dir, "add", name)
			git(t, dir, "commit", "--quiet", "-m", "merged")
		}, nil, []string{"+only in the merge"}},
	}
	for name, c := range cases {
		t.Run(name, func(t *testing.T) {
			f := newBoxedIn(t, newRepos(t))
			c.leave(t, f.dir)
			f.shelve()

			var shown []string
			for _, command := range f.commandsIn() {
				words := strings.Fields(command)
				shown = append(shown, git(t, f.repos.clone, words[1:]...))
			}

			for _, content := range c.files {
				if !strings.Contains(shown[0], content) {
					t.Errorf("the first command does not show %q:\n%s", content, shown[0])
				}
			}
			for _, content := range c.all {
				if !strings.Contains(strings.Join(shown, "\n"), content) {
					t.Errorf("the commands do not show %q:\n%s", content, strings.Join(shown, "\n"))
				}
			}
		})
	}
}

func TestBoxedCloneTakesAnExcludeRule(t *testing.T) {
	f := newBoxedIn(t, newRepos(t))
	command := exec.Command("sh", "-c", "echo left-out.txt >> .git/info/exclude")
	command.Dir = f.dir

	if printed, err := command.CombinedOutput(); err != nil {
		t.Fatalf("write an exclude rule: %v: %s", err, printed)
	}

	writeFile(t, filepath.Join(f.dir, "left-out.txt"), "left out")
	if got := git(t, f.dir, "status", "--porcelain"); got != "" {
		t.Errorf("status = %q, want the file left out", got)
	}
}
