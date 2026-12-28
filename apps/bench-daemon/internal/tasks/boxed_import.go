package tasks

import (
	"bufio"
	"bytes"
	"cmp"
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
)

const (
	defaultImportLimit       = 2 << 30
	defaultImportMemoryLimit = 1 << 30

	cleanLine  = "clean\n"
	unsureLine = "unsure\n"
	maxHeader  = 512
)

var savedLine = regexp.MustCompile(`^saved ([0-9a-f]{40}|[0-9a-f]{64})((?: [a-z-]+)*)\n$`)

// lostStates is the bench's own sentence for each code of a state that a resume
// does not make again.
var lostStates = map[string]string{
	"bisect":             "A bisect was under way. It is not resumed.",
	"cherry-pick":        "A cherry-pick was under way. It is not resumed; its files and commits are kept.",
	"conflict":           "Files were in conflict. They come back as they were, conflict markers and all, but not staged. Each staged version is kept in a commit.",
	"intent-to-add":      "Files marked to be added, with nothing staged, come back untracked.",
	"line-endings":       "Some files had CRLF line endings that are not kept. They come back with LF.",
	"lfs-objects":        "The clone held Git LFS objects, which are not kept. Files that were checked out come back with their content. Other commits have only the pointers.",
	"linked-worktree":    "There were linked worktrees. They are not made again. What was committed or staged in them is kept as commits, and so are the files of those inside the task's folder.",
	"merge":              "A merge was under way. It is not resumed; its files and commits are kept.",
	"nested-repository":  "A repository inside the folder was not kept. It had nothing uncommitted, and by its own records each of its commits is on a remote with a network address.",
	"outside-worktree":   "A linked worktree was outside the task's folder, or could not be read there. Its files that were neither committed nor staged are not kept.",
	"rebase":             "A rebase was under way. It is not resumed; its files and commits are kept.",
	"revert":             "A revert was under way. It is not resumed; its files and commits are kept.",
	"started-repository": "A repository was started in a folder whose files were saved with the rest. The files are kept. The repository is not, nor is a version that was only staged in it. By its own records each of its commits is on a remote with a network address.",
	"submodule-pointer":  "A submodule was at a commit that was not staged. That commit comes back staged. The submodule is not checked out.",
	"symbolic-ref":       "Symbolic refs come back as plain ones, at the commits they named.",
}

// statesIn are the codes listed after the commit of a saved line, each one the
// bench knows, in order and once.
func statesIn(listed string) ([]string, error) {
	states := strings.Fields(listed)
	for i, state := range states {
		if lostStates[state] == "" || (i > 0 && states[i-1] >= state) {
			return nil, errors.New("the container answered a state the bench does not know")
		}
	}
	if strings.Join(append([]string{""}, states...), " ") != listed {
		return nil, errors.New("the container answered neither clean nor saved")
	}
	return states, nil
}

// saveBoxed puts the work of a boxed chat's clone, which only a container
// reads, on the task's saved branch of the bench's clone. What the container
// prints is taken for hostile: it is imported into a repository of the bench's
// own, checked there, and only then moved on. The clone's lock is held to read
// from that clone and to write to it, not while the container runs.
func (g *GitWorkspaces) saveBoxed(ctx context.Context, entry LedgerEntry) error {
	if g.Boxes == nil {
		return errNoContainers
	}
	if !exists(entry.Clone) {
		return fmt.Errorf("its clone %s is gone", entry.Clone)
	}
	known, pushed, err := g.knownCommits(ctx, entry)
	if err != nil {
		return err
	}

	scratch, err := os.MkdirTemp("", "dash-boxed-*")
	if err != nil {
		return err
	}
	defer func() { _ = os.RemoveAll(scratch) }()
	answer, err := os.Create(filepath.Join(scratch, "answer"))
	if err != nil {
		return err
	}
	defer func() { _ = answer.Close() }()

	request := boxedRequest{Op: "save", Repository: entry.Repository, Known: known, Pushed: pushed, PendingFiles: pendingFiles}
	err = g.runBoxed(ctx, request, sandbox.FolderRun{
		TaskID: entry.TaskID, ClaimID: entry.ClaimID, Dir: entry.Dir,
		Output: answer, MaxOutput: g.importLimit() + maxHeader,
	})
	if err != nil {
		return err
	}
	if _, err := answer.Seek(0, io.SeekStart); err != nil {
		return err
	}
	return g.importSaved(ctx, entry, known, answer, scratch)
}

// knownCommits answers those of the commit the clone started from, the default
// branch and the saved branch that the bench's clone has, which a saved pack
// can leave out, and as pushed those of them that are on GitHub, which the
// saved branch is not.
func (g *GitWorkspaces) knownCommits(ctx context.Context, entry LedgerEntry) (known, pushed []string, err error) {
	defer g.clones.lock(entry.Clone)()

	_, tip, err := g.savedTip(ctx, entry.Clone, entry.TaskID)
	if err != nil {
		return nil, nil, err
	}
	fromGitHub := []string{entry.Start}
	if branch, err := g.defaultBranch(ctx, entry.Clone); err == nil {
		fromGitHub = append(fromGitHub, "refs/remotes/"+remoteName+"/"+branch)
	}
	if pushed, err = g.commitsOf(ctx, entry.Clone, fromGitHub...); err != nil {
		return nil, nil, err
	}
	saved, err := g.commitsOf(ctx, entry.Clone, tip)
	if err != nil {
		return nil, nil, err
	}
	known = slices.Concat(pushed, saved)
	slices.Sort(known)
	return slices.Compact(known), pushed, nil
}

// commitsOf answers the commits the clone has of those named, an empty name and
// one it does not have left out.
func (g *GitWorkspaces) commitsOf(ctx context.Context, clone string, names ...string) ([]string, error) {
	var commits []string
	for _, name := range names {
		if name == "" {
			continue
		}
		commit, err := g.git(ctx, clone, "rev-parse", "-q", "--verify", name+"^{commit}")
		if exitCode(err) == 1 {
			continue
		}
		if err != nil {
			return nil, err
		}
		commits = append(commits, commit)
	}
	return commits, nil
}

// importSaved does what the answer of a save says: deletes the saved branch for
// the bench's clone with nothing of its own, leaves it for a folder that cannot
// say what became of it, or moves the work the answer holds onto it.
func (g *GitWorkspaces) importSaved(ctx context.Context, entry LedgerEntry, known []string, answer io.Reader, scratch string) error {
	reader := bufio.NewReaderSize(answer, maxHeader)
	header, err := reader.ReadSlice('\n')
	if err != nil {
		return fmt.Errorf("the container answered neither clean nor saved: %w", err)
	}
	said := string(header)
	saved := savedLine.FindStringSubmatch(said)
	if said == cleanLine || said == unsureLine {
		if _, err := reader.ReadByte(); !errors.Is(err, io.EOF) {
			return fmt.Errorf("the container answered more than %s", strings.TrimSpace(said))
		}
		if said == unsureLine {
			return nil
		}
		defer g.clones.lock(entry.Clone)()
		return g.dropSaved(ctx, entry)
	}
	if saved == nil {
		return errors.New("the container answered neither clean nor saved")
	}
	states, err := statesIn(saved[2])
	if err != nil {
		return err
	}

	defer g.clones.lock(entry.Clone)()
	quarantine, err := g.newQuarantine(ctx, entry.Clone, filepath.Join(scratch, "quarantine.git"), known)
	if err != nil {
		return err
	}
	if err := quarantine.receive(ctx, reader, saved[1], g.importLimit()); err != nil {
		return fmt.Errorf("the saved work was refused: %w", err)
	}

	ref, previous, err := g.savedTip(ctx, entry.Clone, entry.TaskID)
	if err != nil {
		return err
	}
	if previous != "" {
		isEnvelope, err := g.isEnvelope(ctx, entry.Clone, previous)
		if err != nil {
			return err
		}
		if !isEnvelope {
			return fmt.Errorf("the branch %s: %w", savedBranch(entry.TaskID), ErrHostFolder)
		}
	}
	if err := quarantine.seal(ctx, entry.TaskID, saved[1], previous, states); err != nil {
		return err
	}
	return g.takeFrom(ctx, entry.Clone, quarantine.dir, ref)
}

// quarantine is a bare repository of the bench's own that borrows the objects of
// the bench's clone, where what a container printed is checked.
type quarantine struct {
	git     GitRunner
	program string
	dir     string
	env     []string
}

// newQuarantine makes a quarantine at dir with refs on the known commits. No
// setting of the user or the machine reaches it, so none loosens its checks,
// and git dies in it rather than take more memory at once than the limit.
func (g *GitWorkspaces) newQuarantine(ctx context.Context, clone, dir string, known []string) (quarantine, error) {
	found, err := g.git(ctx, clone, "rev-parse", "--path-format=absolute", "--git-common-dir", "--show-object-format")
	if err != nil {
		return quarantine{}, err
	}
	common, format, _ := strings.Cut(found, "\n")

	settings := [][2]string{{"core.hooksPath", os.DevNull}, {"core.protectHFS", "true"}, {"core.protectNTFS", "true"}}
	held := quarantine{
		git: g.Git, program: g.program(), dir: dir,
		env: append(quietEnvironment(settings),
			"GIT_CONFIG_GLOBAL="+os.DevNull, "GIT_CONFIG_SYSTEM="+os.DevNull, "GIT_CONFIG_PARAMETERS=",
			"GIT_NO_REPLACE_OBJECTS=1",
			"GIT_ALLOC_LIMIT="+strconv.FormatInt(cmp.Or(g.ImportMemoryLimit, defaultImportMemoryLimit), 10)),
	}
	if err := os.Mkdir(dir, 0o700); err != nil {
		return quarantine{}, err
	}
	if _, err := held.run(ctx, nil, "init", "--bare", "--quiet", "--template=", "--object-format="+format); err != nil {
		return quarantine{}, err
	}
	alternates := filepath.Join(dir, "objects", "info", "alternates")
	if err := os.WriteFile(alternates, []byte(filepath.Join(common, "objects")+"\n"), 0o600); err != nil {
		return quarantine{}, err
	}
	if shallow := filepath.Join(common, "shallow"); present(shallow) {
		if err := copyFile(shallow, filepath.Join(dir, "shallow")); err != nil {
			return quarantine{}, err
		}
	}
	for i, commit := range known {
		if _, err := held.run(ctx, nil, "update-ref", "refs/known/"+strconv.Itoa(i), commit); err != nil {
			return quarantine{}, err
		}
	}
	return held, nil
}

func (q quarantine) run(ctx context.Context, stdin io.Reader, args ...string) (string, error) {
	var printed bytes.Buffer
	err := q.feed(ctx, stdin, &printed, args...)
	return strings.TrimSpace(printed.String()), err
}

// feed runs git in the quarantine and writes all it prints to stdout.
func (q quarantine) feed(ctx context.Context, stdin io.Reader, stdout io.Writer, args ...string) error {
	full := append([]string{"-C", q.dir, "-c", "core.bigFileThreshold=1024g", "-c", "pack.threads=1"}, args...)
	if stdin == nil {
		stdin = bytes.NewReader(nil)
	}
	stderr, err := q.git.Feed(ctx, q.env, stdin, stdout, q.program, full...)
	if err != nil {
		return fmt.Errorf("git %s: %w: %s", args[0], err, boundedText(stderr, maxGitStderr))
	}
	return nil
}

// receive takes the pack, with every object checked as strictly as git can, and
// makes sure payload is a commit whose whole history is here. The pack stands by
// itself: git refuses a delta against an object it does not hold.
func (q quarantine) receive(ctx context.Context, pack io.Reader, payload string, limit int64) error {
	_, err := q.run(ctx, pack, "index-pack", "--strict", "--stdin", "--threads=1",
		"--max-input-size="+strconv.FormatInt(limit, 10))
	if err != nil {
		return err
	}
	kind, err := q.run(ctx, nil, "cat-file", "-t", payload)
	if err != nil {
		return err
	}
	if kind != "commit" {
		return fmt.Errorf("%s is a %s and no commit", payload, kind)
	}
	return q.requireOwnObjects(ctx, payload)
}

// requireOwnObjects fails when payload reaches an object that neither the pack
// holds nor the known commits reach. The quarantine can read every object of the
// bench's clone, so one outside what the task's clone was given, such as of a
// stash or another branch, would otherwise be saved and go into the task's next
// clone. Both listings are read whole from files.
func (q quarantine) requireOwnObjects(ctx context.Context, payload string) error {
	indexes, err := filepath.Glob(filepath.Join(q.dir, "objects", "pack", "*.idx"))
	if err != nil || len(indexes) != 1 {
		return errors.Join(fmt.Errorf("the quarantine holds %d packs, not the one received", len(indexes)), err)
	}
	index, err := os.Open(indexes[0])
	if err != nil {
		return err
	}
	defer func() { _ = index.Close() }()

	held := map[string]bool{}
	err = q.eachLine(ctx, index, func(line string) error {
		fields := strings.Fields(line)
		if len(fields) < 2 {
			return fmt.Errorf("unexpected line %q in the pack's index", line)
		}
		held[strings.Clone(fields[1])] = true
		return nil
	}, "show-index")
	if err != nil {
		return err
	}

	return q.eachLine(ctx, nil, func(id string) error {
		if !held[id] {
			return fmt.Errorf("it reaches %s, which is not in the pack and not in the history the task was given", id)
		}
		return nil
	}, "rev-list", "--objects", "--no-object-names", payload, "--not", "--all")
}

// eachLine runs git in the quarantine and, once it has ended well, calls take
// with each line it printed.
func (q quarantine) eachLine(ctx context.Context, stdin io.Reader, take func(line string) error, args ...string) error {
	printed, err := os.CreateTemp(q.dir, "listing-*")
	if err != nil {
		return err
	}
	defer func() { _ = printed.Close() }()
	if err := q.feed(ctx, stdin, printed, args...); err != nil {
		return err
	}
	if _, err := printed.Seek(0, io.SeekStart); err != nil {
		return err
	}
	lines := bufio.NewScanner(printed)
	for lines.Scan() {
		if err := take(lines.Text()); err != nil {
			return err
		}
	}
	return lines.Err()
}

// seal puts on the quarantine's saved branch a commit that holds the payload and
// the branch's previous commit in its history, and as its files only a note. So
// checking the branch out runs nothing the task wrote: no attribute, submodule,
// hook or setting of its files is there. The note also says what of states will
// not come back.
func (q quarantine) seal(ctx context.Context, taskID, payload, previous string, states []string) error {
	branch := savedBranch(taskID)
	note := "Dash saved the unfinished work of a task that ran in a container.\n\n" +
		"Its files are not checked out here. To see what changed in them:\n\n" +
		"  git show --format= -m --first-parent " + branch + "^1\n\n" +
		"To see what was staged, and the commits, stashes and annotated tags that are on no remote:\n\n" +
		"  git log -p --diff-merges=first-parent " + branch + "^1 --not --remotes\n"
	if len(states) > 0 {
		note += "\nA resume does not bring all of it back as it was:\n\n"
		for _, state := range states {
			note += "- " + lostStates[state] + "\n"
		}
	}
	blob, err := q.run(ctx, strings.NewReader(note), "hash-object", "-w", "--stdin")
	if err != nil {
		return err
	}
	tree, err := q.run(ctx, strings.NewReader("100644 blob "+blob+"\t"+envelopeFileName+"\n"), "mktree")
	if err != nil {
		return err
	}

	message := fmt.Sprintf("Unfinished work saved by the bench\n\nTask: %s\n\n%s: 1", taskID, envelopeTrailer)
	args := []string{"commit-tree", tree, "-m", message, "-p", payload}
	if previous != "" {
		args = append(args, "-p", previous)
	}
	envelope, err := q.run(ctx, nil, args...)
	if err != nil {
		return err
	}
	_, err = q.run(ctx, nil, "update-ref", branchRefs+branch, envelope)
	return err
}

// takeFrom moves ref from the repository at source into the bench's clone, and
// nothing else. It never rewinds the branch.
func (g *GitWorkspaces) takeFrom(ctx context.Context, clone, source, ref string) error {
	quiet, err := g.notCheckedOut(ctx, clone, ref)
	if err != nil {
		return err
	}
	_, err = quiet.run(ctx, "-c", "protocol.file.allow=always", "-c", "gc.auto=0", "-c", "maintenance.auto=false",
		"-c", "fetch.writeCommitGraph=false", "fetch", "--quiet", "--no-tags", "--no-write-fetch-head", "--no-prune",
		"--no-recurse-submodules", "--update-shallow", source, ref+":"+ref)
	return err
}

// dropSaved deletes the branch an earlier save left, when there is one.
func (g *GitWorkspaces) dropSaved(ctx context.Context, entry LedgerEntry) error {
	ref, tip, err := g.savedTip(ctx, entry.Clone, entry.TaskID)
	if err != nil || tip == "" {
		return err
	}
	isEnvelope, err := g.isEnvelope(ctx, entry.Clone, tip)
	if err != nil || !isEnvelope {
		return err
	}
	quiet, err := g.notCheckedOut(ctx, entry.Clone, ref)
	if err != nil {
		return err
	}
	_, err = quiet.run(ctx, "update-ref", "--no-deref", "-d", ref, tip)
	return err
}

// notCheckedOut answers the bench's clone, ready to change ref, unless ref is
// checked out in it or in one of its worktrees.
func (g *GitWorkspaces) notCheckedOut(ctx context.Context, clone, ref string) (quietRepo, error) {
	quiet, err := workSaver{git: g.Git, program: g.program()}.quiet(ctx, clone)
	if err != nil {
		return quietRepo{}, err
	}
	worktrees, err := quiet.worktrees(ctx)
	if err != nil {
		return quietRepo{}, err
	}
	branch := strings.TrimPrefix(ref, branchRefs)
	if slices.ContainsFunc(worktrees, func(worktree listedWorktree) bool { return worktree.branch == branch }) {
		return quietRepo{}, fmt.Errorf("the branch %s is checked out", branch)
	}
	return quiet, nil
}

func (g *GitWorkspaces) importLimit() int64 { return cmp.Or(g.ImportLimit, defaultImportLimit) }
