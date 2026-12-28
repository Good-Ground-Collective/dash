package tasks_test

import (
	"bytes"
	"compress/zlib"
	"crypto/sha1"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

// forger writes objects by hand, as a container that lies would, into a clone
// of the bench's own repository.
type forger struct {
	t     *testing.T
	dir   string
	base  string
	wrote []string
}

func newForger(t *testing.T, r *repos) *forger {
	t.Helper()

	dir := filepath.Join(t.TempDir(), "forged")
	git(t, filepath.Dir(dir), "clone", "--quiet", r.origin, dir)
	return &forger{t: t, dir: dir, base: git(t, dir, "rev-parse", "HEAD")}
}

func (f *forger) feed(input []byte, args ...string) []byte {
	f.t.Helper()

	command := exec.Command("git", append([]string{"-C", f.dir}, args...)...)
	command.Stdin = bytes.NewReader(input)
	var said bytes.Buffer
	command.Stderr = &said
	printed, err := command.Output()
	if err != nil {
		f.t.Fatalf("git %v: %v: %s", args, err, said.String())
	}
	return printed
}

func (f *forger) object(kind string, content []byte) string {
	f.t.Helper()

	id := strings.TrimSpace(string(f.feed(content, "hash-object", "-t", kind, "-w", "--literally", "--stdin")))
	f.wrote = append(f.wrote, id)
	return id
}

func (f *forger) blob(content string) string { return f.object("blob", []byte(content)) }

// blobs writes count different blobs with one git, as one each is slow.
func (f *forger) blobs(count int) []string {
	f.t.Helper()

	dir := f.t.TempDir()
	var paths strings.Builder
	for i := range count {
		path := filepath.Join(dir, fmt.Sprint(i))
		writeFile(f.t, path, fmt.Sprint(i))
		paths.WriteString(path + "\n")
	}
	ids := strings.Fields(string(f.feed([]byte(paths.String()), "hash-object", "-w", "--stdin-paths")))
	f.wrote = append(f.wrote, ids...)
	return ids
}

// entry is one line of a tree as git stores it.
func entry(mode, name, id string) []byte {
	raw := make([]byte, len(id)/2)
	for i := range raw {
		_, _ = fmt.Sscanf(id[2*i:2*i+2], "%02x", &raw[i])
	}
	return append([]byte(mode+" "+name+"\x00"), raw...)
}

func (f *forger) tree(entries ...[]byte) string {
	f.t.Helper()
	return f.object("tree", bytes.Join(entries, nil))
}

func (f *forger) commit(tree string) string {
	f.t.Helper()

	who := "Forger <forger@example.invalid> 1700000000 +0000"
	return f.object("commit", fmt.Appendf(nil, "tree %s\nparent %s\nauthor %s\ncommitter %s\n\nforged\n", tree, f.base, who, who))
}

// answer is what a save prints for payload, with a pack of the objects written
// so far but those of leftOut.
func (f *forger) answer(payload string, leftOut ...string) []byte {
	f.t.Helper()

	var listed strings.Builder
	for _, id := range f.wrote {
		if !slices.Contains(leftOut, id) {
			listed.WriteString(id + "\n")
		}
	}
	pack := f.feed([]byte(listed.String()), "pack-objects", "--stdout", "-q")
	return append([]byte("saved "+payload+"\n"), pack...)
}

func TestBoxedImportRefusesWhatAHostileContainerPrints(t *testing.T) {
	named := func(name string) func(f *forger) []byte {
		return func(f *forger) []byte {
			return f.answer(f.commit(f.tree(entry("100644", name, f.blob("x")))))
		}
	}
	headed := func(states string) func(f *forger) []byte {
		return func(f *forger) []byte {
			payload := f.commit(f.tree(entry("100644", "a", f.blob("x"))))
			return bytes.Replace(f.answer(payload), []byte(payload+"\n"), []byte(payload+states+"\n"), 1)
		}
	}
	cases := map[string]func(f *forger) []byte{
		"a tree entry .GIT":         named(".GIT"),
		"a tree entry .git":         named(".git"),
		"a tree entry git~1":        named("git~1"),
		"a tree entry a\\.git":      named(`a\.git`),
		"a name HFS reads as .git":  named(".g\u200cit"),
		"a name NTFS reads as .git": named(".git::$INDEX_ALLOCATION"),
		"a .gitmodules that is a link": func(f *forger) []byte {
			return f.answer(f.commit(f.tree(entry("120000", ".gitmodules", f.blob("elsewhere")))))
		},
		"a submodule URL that is an option": func(f *forger) []byte {
			modules := f.blob("[submodule \"s\"]\n\tpath = s\n\turl = -oProxyCommand=id\n")
			return f.answer(f.commit(f.tree(entry("100644", ".gitmodules", modules))))
		},
		"a blob that inflates past the memory limit": func(f *forger) []byte {
			return f.answer(f.commit(f.tree(entry("100644", "bomb", f.blob(strings.Repeat("\x00", 96<<20))))))
		},
		"a tree that inflates past the memory limit": func(f *forger) []byte {
			blob := f.blob("x")
			var entries [][]byte
			for i := range 2_000_000 {
				entries = append(entries, entry("100644", fmt.Sprintf("file-%09d", i), blob))
			}
			return f.answer(f.commit(f.tree(entries...)))
		},
		"a pack larger than the limit": func(f *forger) []byte {
			var noise strings.Builder
			for i := range 300_000 {
				fmt.Fprintf(&noise, "%x", i*2654435761)
			}
			return f.answer(f.commit(f.tree(entry("100644", "large", f.blob(noise.String())))))
		},
		"a cut short pack": func(f *forger) []byte {
			answer := f.answer(f.commit(f.tree(entry("100644", "a", f.blob("x")))))
			return answer[:len(answer)-30]
		},
		"a commit whose tree is missing": func(f *forger) []byte {
			tree := f.tree(entry("100644", "a", f.blob("x")))
			return f.answer(f.commit(tree), tree)
		},
		"a payload that is not in the pack": func(f *forger) []byte {
			payload := f.commit(f.tree(entry("100644", "a", f.blob("x"))))
			return f.answer(payload, payload)
		},
		"a tag as the payload": func(f *forger) []byte {
			tag := f.object("tag", fmt.Appendf(nil, "object %s\ntype commit\ntag t\ntagger F <f@example.invalid> 1700000000 +0000\n\nt\n", f.base))
			return f.answer(tag)
		},
		"a state the bench does not know":     headed(" made-up-by-the-box"),
		"a state twice":                       headed(" merge merge"),
		"states out of order":                 headed(" rebase merge"),
		"a state after two spaces":            headed("  merge"),
		"a space after the states":            headed(" merge "),
		"a state after a tab":                 headed("\tmerge"),
		"states past the end of a first line": headed(strings.Repeat(" merge", 100)),
		"clean with a state":                  func(*forger) []byte { return []byte("clean merge\n") },
		"a wrong first line":                  func(*forger) []byte { return []byte("done\n") },
		"a first line with no end":            func(*forger) []byte { return []byte("saved " + strings.Repeat("a", 500)) },
		"an id of another length":             func(*forger) []byte { return []byte("saved " + strings.Repeat("a", 41) + "\nPACK") },
		"an id in capitals":                   func(*forger) []byte { return []byte("saved " + strings.Repeat("A", 40) + "\nPACK") },
		"clean followed by more":              func(*forger) []byte { return []byte("clean\nmore") },
		"nothing at all":                      func(*forger) []byte { return []byte{} },
		"an id followed by no pack":           func(f *forger) []byte { return []byte("saved " + f.base + "\n") },
	}
	for name, forge := range cases {
		t.Run(name, func(t *testing.T) {
			f := newBoxedIn(t, newRepos(t))
			f.workspaces.ImportLimit, f.workspaces.ImportMemoryLimit = 1<<20, 48<<20
			f.containers.answer = forge(newForger(t, f.repos))
			before := git(t, f.repos.clone, "count-objects", "-v")

			err := f.workspaces.Release(t.Context(), "task-1")

			if err == nil {
				t.Fatal("Release() succeeded, want the answer refused")
			}
			t.Log(err)
			if tip := f.savedTip(); tip != "" {
				t.Errorf("saved branch is at %s, want none", tip)
			}
			if after := git(t, f.repos.clone, "count-objects", "-v"); after != before {
				t.Errorf("the bench clone's objects changed:\n%s\nwas\n%s", after, before)
			}
			if _, err := os.Stat(f.dir); errors.Is(err, os.ErrNotExist) {
				t.Error("the folder is gone, want it kept")
			}
		})
	}
}

func TestBoxedImportTakesAnHonestForgedAnswer(t *testing.T) {
	f := newBoxedIn(t, newRepos(t))
	forged := newForger(t, f.repos)
	f.containers.answer = forged.answer(forged.commit(forged.tree(entry("100644", "a", forged.blob("x")))))
	git(t, f.repos.clone, "config", "fsck.hasDotgit", "ignore")

	if err := f.workspaces.Release(t.Context(), "task-1"); err != nil {
		t.Fatalf("Release() failed: %v", err)
	}

	if got := git(t, f.repos.clone, "show", boxedBranch+"^1:a"); got != "x" {
		t.Errorf("saved file = %q, want x", got)
	}
	if got := git(t, f.repos.clone, "tag"); got != "" {
		t.Errorf("tags = %q, want none", got)
	}
	head, err := os.ReadFile(filepath.Join(f.repos.clone, ".git", "FETCH_HEAD"))
	if err == nil && strings.Contains(string(head), "quarantine") {
		t.Errorf("the import wrote FETCH_HEAD: %s", head)
	}
}

// unshared leaves in the bench's clone work a boxed task is never given: a
// private branch and a stash. It answers the blob of each and the branch's
// commit.
func unshared(t *testing.T, r *repos) (branchBlob, stashBlob, commit string) {
	t.Helper()

	git(t, r.clone, "checkout", "--quiet", "-b", "unshared")
	writeFile(t, filepath.Join(r.clone, "unshared.txt"), "content of the unshared branch")
	git(t, r.clone, "add", "unshared.txt")
	git(t, r.clone, "commit", "-m", "unshared")
	commit = git(t, r.clone, "rev-parse", "HEAD")
	branchBlob = git(t, r.clone, "rev-parse", "HEAD:unshared.txt")
	git(t, r.clone, "checkout", "--quiet", "main")
	writeFile(t, filepath.Join(r.clone, "first.txt"), "content of the stash")
	git(t, r.clone, "stash", "push")
	return branchBlob, git(t, r.clone, "rev-parse", "stash@{0}:first.txt"), commit
}

// deltaPack is a pack of the objects of pack and one more, made of base, which
// the pack does not hold, and size more bytes of it.
func deltaPack(t *testing.T, pack []byte, base string, size int, more string) []byte {
	t.Helper()

	varint := func(n int) []byte {
		var out []byte
		for ; n >= 0x80; n >>= 7 {
			out = append(out, byte(n)|0x80)
		}
		return append(out, byte(n))
	}
	delta := append(varint(size), varint(size+len(more))...)
	delta = append(delta, 0x90, byte(size), byte(len(more)))
	delta = append(delta, more...)

	body := pack[:len(pack)-sha1.Size]
	out := append([]byte{}, body...)
	binary.BigEndian.PutUint32(out[8:], binary.BigEndian.Uint32(out[8:])+1)

	const refDelta = 7
	length := len(delta)
	first := byte(refDelta<<4) | byte(length&0x0f)
	if length >>= 4; length > 0 {
		out = append(append(out, first|0x80), varint(length)...)
	} else {
		out = append(out, first)
	}
	raw, err := hex.DecodeString(base)
	if err != nil {
		t.Fatal(err)
	}
	var packed bytes.Buffer
	compressor := zlib.NewWriter(&packed)
	_, err = compressor.Write(delta)
	if err := errors.Join(err, compressor.Close()); err != nil {
		t.Fatal(err)
	}
	out = append(append(out, raw...), packed.Bytes()...)
	sum := sha1.Sum(out)
	return append(out, sum[:]...)
}

func TestBoxedImportRefusesObjectsTheTaskWasNotGiven(t *testing.T) {
	cases := map[string]func(t *testing.T, f *forger, branchBlob, stashBlob, commit string) []byte{
		"a tree that names a blob of another branch": func(_ *testing.T, f *forger, branchBlob, _, _ string) []byte {
			return f.answer(f.commit(f.tree(entry("100644", "a", branchBlob))))
		},
		"a tree that names a blob of a stash": func(_ *testing.T, f *forger, _, stashBlob, _ string) []byte {
			return f.answer(f.commit(f.tree(entry("100644", "a", stashBlob))))
		},
		"such a blob after a listing too long to hold in one piece": func(_ *testing.T, f *forger, branchBlob, _, _ string) []byte {
			var entries [][]byte
			for i, id := range f.blobs(30_000) {
				entries = append(entries, entry("100644", fmt.Sprintf("file-%05d", i), id))
			}
			entries = append(entries, entry("100644", "zzz", branchBlob))
			return f.answer(f.commit(f.tree(entries...)))
		},
		"a parent of another branch": func(_ *testing.T, f *forger, _, _, commit string) []byte {
			f.base = commit
			return f.answer(f.commit(f.tree(entry("100644", "a", f.blob("x")))))
		},
		"another branch as the payload": func(_ *testing.T, f *forger, _, _, commit string) []byte {
			return f.answer(commit)
		},
		"a delta against a blob of another branch": func(t *testing.T, f *forger, branchBlob, _, _ string) []byte {
			const private, more = "content of the unshared branch", "!"
			made := f.blob(private + more)
			payload := f.commit(f.tree(entry("100644", "a", made)))
			answer := f.answer(payload, made)
			header := len("saved \n") + len(payload)
			return append(answer[:header:header], deltaPack(t, answer[header:], branchBlob, len(private), more)...)
		},
	}
	for name, forge := range cases {
		t.Run(name, func(t *testing.T) {
			r := newRepos(t)
			branchBlob, stashBlob, commit := unshared(t, r)
			f := newBoxedIn(t, r)
			forged := newForger(t, r)
			if name == "a parent of another branch" {
				forged.feed(nil, "fetch", "--quiet", r.clone, "unshared")
			}
			f.containers.answer = forge(t, forged, branchBlob, stashBlob, commit)
			before := git(t, r.clone, "for-each-ref")

			err := f.workspaces.Release(t.Context(), "task-1")

			if err == nil || !strings.Contains(err.Error(), "the saved work was refused") {
				t.Fatalf("Release() = %v, want the answer refused", err)
			}
			t.Log(err)
			if after := git(t, r.clone, "for-each-ref"); after != before {
				t.Errorf("the bench clone's refs changed:\n%s\nwere\n%s", after, before)
			}
		})
	}
}

// TestBoxedSaveTakesHonestWorkMadeOfOlderObjects saves work that reaches
// objects the box already had, further back than the commits it started from.
func TestBoxedSaveTakesHonestWorkMadeOfOlderObjects(t *testing.T) {
	history := func(t *testing.T) *repos {
		r := newRepos(t)
		r.push("changing.txt", "first version")
		r.push("changing.txt", "second version")
		r.push("changing.txt", "third version")
		return r
	}
	cases := map[string]func(t *testing.T, f *boxedFixture){
		"a file as it was before": func(t *testing.T, f *boxedFixture) {
			writeFile(t, filepath.Join(f.dir, "changing.txt"), "first version")
		},
		"a file as it was before, in a clone with bitmaps": func(t *testing.T, f *boxedFixture) {
			git(t, f.dir, "repack", "--quiet", "-a", "-d", "--write-bitmap-index")
			writeFile(t, filepath.Join(f.dir, "changing.txt"), "first version")
		},
		"a revert": func(t *testing.T, f *boxedFixture) {
			git(t, f.dir, "revert", "--no-edit", "HEAD~1..HEAD")
		},
		"a merge of an older branch": func(t *testing.T, f *boxedFixture) {
			git(t, f.dir, "checkout", "--quiet", "-b", "older", "HEAD~2")
			writeFile(t, filepath.Join(f.dir, "older.txt"), "of the older branch")
			git(t, f.dir, "add", "older.txt")
			git(t, f.dir, "commit", "-m", "older")
			git(t, f.dir, "checkout", "--quiet", "-b", "merged", "origin/main")
			git(t, f.dir, "merge", "--no-edit", "older")
		},
		"a clone whose origin moved on": func(t *testing.T, f *boxedFixture) {
			writeFile(t, filepath.Join(f.dir, "changing.txt"), "second version")
			f.repos.push("changing.txt", "fourth version")
			f.repos.push("later.txt", "later")
			git(t, f.repos.clone, "fetch", "--quiet", "origin")
		},
		"a save on top of a save": func(t *testing.T, f *boxedFixture) {
			writeFile(t, filepath.Join(f.dir, "changing.txt"), "first version")
			f.resumeBoxed()
			writeFile(t, filepath.Join(f.dir, "changing.txt"), "second version")
		},
		"more new objects than one listing holds": func(t *testing.T, f *boxedFixture) {
			for i := range 30_000 {
				writeFile(t, filepath.Join(f.dir, "many", fmt.Sprint(i)), fmt.Sprint("content ", i))
			}
		},
	}
	for name, work := range cases {
		t.Run(name, func(t *testing.T) {
			f := newBoxedIn(t, history(t))
			work(t, f)
			want := git(t, f.dir, "status", "--porcelain", "--untracked-files=all")

			f.resumeBoxed()

			if got := git(t, f.dir, "status", "--porcelain", "--untracked-files=all"); got != want {
				t.Errorf("status after a resume = %q, want %q", got, want)
			}
		})
	}
	t.Run("a shallow clone", func(t *testing.T) {
		r := history(t)
		if err := os.RemoveAll(r.clone); err != nil {
			t.Fatal(err)
		}
		git(t, filepath.Dir(r.clone), "clone", "--depth=3", "file://"+r.origin, r.clone)
		f := newBoxedIn(t, r)
		git(t, f.dir, "checkout", "--quiet", "-b", "older", "HEAD~2")
		writeFile(t, filepath.Join(f.dir, "changing.txt"), "third version")
		git(t, f.dir, "commit", "-am", "on an older commit")
		writeFile(t, filepath.Join(f.dir, "changing.txt"), "first version")

		f.resumeBoxed()

		if got := read(t, filepath.Join(f.dir, "changing.txt")); got != "first version" {
			t.Errorf("changing.txt = %q, want first version", got)
		}
	})
}
