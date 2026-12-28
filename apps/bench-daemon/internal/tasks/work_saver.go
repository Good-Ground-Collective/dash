package tasks

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
)

const (
	branchRefs        = "refs/heads/"
	savedBranchPrefix = "dash-task/"

	gitlinkMode       = "160000"
	shortCommit       = 12
	maxNestedName     = 100
	commitsPerCommand = 500
)

var (
	outsideBranchName = regexp.MustCompile(`[^A-Za-z0-9_-]+`)
)

// pendingFiles are the files of a worktree's git folder that name commits an
// unfinished operation holds and no ref may reach.
var pendingFiles = []string{
	"MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "BISECT_START", "MERGE_AUTOSTASH",
	"rebase-merge/orig-head", "rebase-merge/autostash", "rebase-apply/orig-head", "rebase-apply/autostash",
}

// savedBranch is the branch a task's work is saved on.
func savedBranch(taskID string) string { return savedBranchPrefix + taskID }

// leftBehindRef holds the commits that only the reflog of the worktree saved on
// branch knows. It is no branch, as most are copies of commits that were pushed
// under another id.
func leftBehindRef(branch string) string { return "refs/" + branch + "/reflog" }

// workSaver puts what a task's folder holds that exists nowhere else on local
// branches of its clone, which are never pushed, and commits only a reflog
// knows on a ref that is no branch. It runs nothing from the
// repository: no hook, filter, signing or file system monitor, and it needs no
// git identity. It only ever adds commits and moves or deletes its own refs,
// and leaves the worktree's index as it was. What it cannot put in
// the clone, a commit of a repository inside the folder that is not pushed,
// makes the save fail. boxed_git.js holds the same rules for the clone of a
// boxed task, except that it takes no remote-tracking ref's word for what is
// pushed and does not save while a git am is stopped: change both.
type workSaver struct {
	git     GitRunner
	program string
}

// listedWorktree is one entry of a clone's worktree list.
type listedWorktree struct {
	path   string
	head   string
	branch string
}

// taskFolder is what saving one task's folder needs to know of its clone.
type taskFolder struct {
	clone  quietRepo
	common string
	// own are the resolved paths of the worktrees that are the task's: the one
	// at its folder and those below it.
	own map[string]bool
	// gitDirs are the git folders the clone keeps of its worktrees, by the
	// worktree's resolved path.
	gitDirs map[string]string
	// elsewhere are the branches checked out outside the task's folder.
	elsewhere map[string]bool
}

// snapshot is what one worktree holds. An empty head is a branch with no
// commit yet, whose headTree is the empty tree.
type snapshot struct {
	head     string
	headTree string
	tree     string
	// staged is the tree of the index, or empty when the files are gone. An
	// index with conflicts has no tree, so it is then that of its other entries,
	// with each conflicted path as tree has it.
	staged   string
	unmerged bool
	on       string
	// pending are commits the worktree holds apart from its head.
	pending []string
	// visited are the commits its HEAD's reflog names.
	visited []string
}

// save saves the worktree at folder, and every worktree of the clone below it,
// the latter on branches named after branch and where they are. The caller
// holds the clone's lock. An error means something may not have been saved, so
// the folder must be kept.
func (s workSaver) save(ctx context.Context, clone, folder, branch string) error {
	info, err := os.Lstat(folder)
	switch {
	case errors.Is(err, fs.ErrNotExist):
	case err != nil:
		return err
	case !info.IsDir():
		return fmt.Errorf("%s is no longer a folder", folder)
	default:
		restoreOwnerAccess(folder)
		if err := checkRulesInFolder(ctx, folder); err != nil {
			return err
		}
	}

	quiet, err := s.quiet(ctx, clone)
	if err != nil {
		return err
	}
	common, err := quiet.run(ctx, "rev-parse", "--path-format=absolute", "--git-common-dir")
	if err != nil {
		return err
	}
	worktrees, err := quiet.worktrees(ctx)
	if err != nil {
		return err
	}

	common = resolvePath(common)
	gitDirs, err := worktreeGitDirs(common)
	if err != nil {
		return err
	}

	root := resolvePath(folder)
	task := taskFolder{clone: quiet, common: common, own: map[string]bool{}, gitDirs: gitDirs, elsewhere: map[string]bool{}}
	var held *listedWorktree
	var nested []listedWorktree
	for _, worktree := range worktrees {
		worktree.path = resolvePath(fromGitDir(filepath.Join(common, "worktrees", "any"), worktree.path))
		switch {
		case worktree.path == root:
			held = &worktree
		case isBelow(worktree.path, root):
			nested = append(nested, worktree)
		default:
			task.elsewhere[worktree.branch] = true
			continue
		}
		task.own[worktree.path] = true
	}
	for path, gitDir := range gitDirs {
		if (path == root || isBelow(path, root)) && !task.own[path] {
			return fmt.Errorf("git does not list the worktree %s, whose git folder is %s", path, gitDir)
		}
	}

	if held == nil && info != nil {
		if entries, err := os.ReadDir(folder); err != nil || len(entries) > 0 {
			return errors.Join(fmt.Errorf("%s is not a worktree of %s", folder, clone), err)
		}
	}
	if gitDir := filepath.Join(common, "worktrees", filepath.Base(root)); held == nil && damagedRecord(gitDir) {
		return fmt.Errorf("the files of %s are gone and %s does not say where its worktree is", folder, gitDir)
	}
	for _, worktree := range nested {
		relative, err := filepath.Rel(root, worktree.path)
		if err != nil {
			return err
		}
		name := outsideBranchName.ReplaceAllString(relative, "-")
		name = strings.Trim(name[:min(len(name), maxNestedName)], "-")
		if err := s.saveWorktree(ctx, task, worktree, branch+"-worktree-"+name, branch); err != nil {
			return fmt.Errorf("save the worktree %s: %w", worktree.path, err)
		}
	}
	if held == nil {
		return nil
	}
	return s.saveWorktree(ctx, task, *held, branch, branch)
}

func (s workSaver) saveWorktree(ctx context.Context, task taskFolder, worktree listedWorktree, branch, taskBranch string) error {
	entries, err := os.ReadDir(worktree.path)
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return err
	}

	var held snapshot
	if len(entries) == 0 {
		held, err = s.goneSnapshot(ctx, task, worktree)
	} else {
		held, err = s.snapshot(ctx, task, worktree.path, task.common)
	}
	if err != nil {
		return err
	}
	if commitID.MatchString(worktree.head) && strings.Trim(worktree.head, "0") != "" {
		held.pending = append(held.pending, worktree.head)
	}
	taskID := strings.TrimPrefix(taskBranch, savedBranchPrefix)
	if err := keep(ctx, task, held, branch, taskID); err != nil {
		return err
	}
	return keepLeftBehind(ctx, task, held.visited, branch, taskID)
}

// goneSnapshot is what is left of a worktree whose files are gone: its head and
// the commits its git folder names. The submodules in that folder are checked,
// as it goes with the worktree.
func (s workSaver) goneSnapshot(ctx context.Context, task taskFolder, worktree listedWorktree) (snapshot, error) {
	empty, err := task.clone.run(ctx, "mktree")
	if err != nil {
		return snapshot{}, err
	}
	held := snapshot{headTree: empty, tree: empty, on: worktree.branch}
	if strings.Trim(worktree.head, "0") != "" {
		held.head = worktree.head
		if held.headTree, err = task.clone.run(ctx, "rev-parse", "--verify", worktree.head+"^{tree}"); err != nil {
			return snapshot{}, err
		}
		held.tree = held.headTree
	}

	gitDir, found := task.gitDirs[worktree.path]
	if !found {
		return snapshot{}, fmt.Errorf("the files of the worktree %s are gone and its git folder cannot be found", worktree.path)
	}
	if held.pending, err = task.clone.pendingCommits(ctx, gitDir); err != nil {
		return snapshot{}, err
	}
	if held.visited, err = task.clone.reflogCommits(ctx, gitDir, held.head != ""); err != nil {
		return snapshot{}, err
	}
	return held, s.checkModules(ctx, filepath.Join(gitDir, "modules"))
}

// snapshot reads the worktree at dir into trees, through a copy of its index.
// common is the git folder it must belong to, or empty for a repository of its
// own. The copy keeps the index's time, by which git tells an edit made in the
// same second as the index was written. The conflicts of an index are settled
// in a second copy, as addAll finds the repositories in the folder by what its
// own index does not list.
func (s workSaver) snapshot(ctx context.Context, task taskFolder, dir, common string) (snapshot, error) {
	repo, err := s.quiet(ctx, dir)
	if err != nil {
		return snapshot{}, err
	}
	found, err := repo.run(ctx, "rev-parse", "--path-format=absolute", "--show-toplevel", "--git-common-dir", "--git-dir")
	if err != nil {
		return snapshot{}, err
	}
	paths := strings.Split(found, "\n")
	if len(paths) != 3 || resolvePath(paths[0]) != resolvePath(dir) || (common != "" && resolvePath(paths[1]) != common) {
		return snapshot{}, fmt.Errorf("%s is no longer the worktree it was made as", dir)
	}
	gitDir := paths[2]
	if err := checkRulesInGitFolder(paths[1]); err != nil {
		return snapshot{}, err
	}

	var held snapshot
	if held.head, held.headTree, err = repo.headCommit(ctx); err != nil {
		return snapshot{}, err
	}
	if held.on, err = repo.currentBranch(ctx); err != nil {
		return snapshot{}, err
	}
	if held.pending, err = repo.pendingCommits(ctx, gitDir); err != nil {
		return snapshot{}, err
	}
	if held.visited, err = repo.reflogCommits(ctx, gitDir, held.head != ""); err != nil {
		return snapshot{}, err
	}
	if err := s.checkModules(ctx, filepath.Join(gitDir, "modules")); err != nil {
		return snapshot{}, err
	}

	scratch, err := os.MkdirTemp("", "dash-index-*")
	if err != nil {
		return snapshot{}, err
	}
	defer func() { _ = os.RemoveAll(scratch) }()
	index := filepath.Join(scratch, "index")
	copied, err := copyIndex(ctx, repo, index)
	if err != nil {
		return snapshot{}, err
	}
	repo = repo.withIndex(index)
	if !copied {
		tree := "--empty"
		if held.head != "" {
			tree = held.head
		}
		if _, err := repo.run(ctx, "read-tree", tree); err != nil {
			return snapshot{}, err
		}
	}

	staged, err := repo.list(ctx, "ls-files", "-s", "-z")
	if err != nil {
		return snapshot{}, err
	}
	var conflicted, gitlinks []string
	for _, line := range staged {
		meta, path, _ := strings.Cut(line, "\t")
		fields := strings.Fields(meta)
		if len(fields) != 3 {
			return snapshot{}, fmt.Errorf("read the index of %s: unexpected entry %q", dir, line)
		}
		if fields[2] != "0" {
			conflicted = append(conflicted, path)
		}
		if fields[0] == gitlinkMode && !slices.Contains(gitlinks, path) {
			gitlinks = append(gitlinks, path)
		}
	}
	held.unmerged = len(conflicted) > 0
	stagedIndex := filepath.Join(scratch, "staged-index")
	if held.unmerged {
		err = copyFile(index, stagedIndex)
	} else {
		held.staged, err = repo.run(ctx, "write-tree")
	}
	if err != nil {
		return snapshot{}, err
	}
	if err := repo.showHiddenEdits(ctx, dir); err != nil {
		return snapshot{}, err
	}

	if err := s.addAll(ctx, task, repo, dir, gitlinks); err != nil {
		return snapshot{}, err
	}
	if held.tree, err = repo.run(ctx, "write-tree"); err != nil {
		return snapshot{}, err
	}
	if held.unmerged {
		held.staged, err = repo.withIndex(stagedIndex).writeSettledTree(ctx, slices.Compact(conflicted), held.tree)
	}
	return held, err
}

// addAll adds everything in the worktree that is not ignored to the index.
// git is kept out of the repositories inside it, whose work cannot go in this
// one: each is checked to hold nothing of its own, and a worktree of the
// task's clone is saved by itself. A repository in place of a tracked file is
// checked too, and one with no commit, which git would refuse to add, is saved
// as the file's deletion. A repository started in a folder with tracked files
// does not keep git out, so its files are added, and only its commits are
// checked.
func (s workSaver) addAll(ctx context.Context, task taskFolder, repo quietRepo, dir string, gitlinks []string) error {
	untracked, err := repo.list(ctx, "ls-files", "-o", "--exclude-standard", "-z")
	if err != nil {
		return err
	}

	tracked, err := repo.list(ctx, "ls-files", "-z")
	if err != nil {
		return err
	}
	if err := s.checkStartedRepositories(ctx, task, dir, slices.Concat(tracked, untracked)); err != nil {
		return err
	}
	replaced, err := replacedByRepositories(dir, tracked, gitlinks)
	if err != nil {
		return err
	}

	var excluded []string
	for _, path := range gitlinks {
		full := filepath.Join(dir, path)
		info, err := os.Lstat(full)
		if err != nil || !info.IsDir() {
			continue
		}
		if !present(filepath.Join(full, ".git")) {
			entries, err := os.ReadDir(full)
			if err != nil || len(entries) > 0 {
				return errors.Join(fmt.Errorf("the submodule %s holds files but is no repository", full), err)
			}
			continue
		}
		head, err := s.checkInner(ctx, task, full)
		if err != nil {
			return err
		}
		if head != "" {
			if _, err := repo.run(ctx, "update-index", "--add", "--cacheinfo", gitlinkMode+","+head+","+path); err != nil {
				return err
			}
		}
		excluded = append(excluded, ":(exclude,literal,top)"+path)
	}
	for _, path := range replaced {
		full := filepath.Join(dir, path)
		var head string
		if !task.own[resolvePath(full)] {
			if head, err = s.checkInner(ctx, task, full); err != nil {
				return err
			}
		}
		record := []string{"update-index", "--force-remove", "--", path}
		if head != "" {
			record = []string{"update-index", "--add", "--cacheinfo", gitlinkMode + "," + head + "," + path}
		}
		if _, err := repo.run(ctx, record...); err != nil {
			return err
		}
		excluded = append(excluded, ":(exclude,literal,top)"+path)
	}
	for _, listed := range untracked {
		path, isRepository := strings.CutSuffix(listed, "/")
		if !isRepository {
			continue
		}
		full := filepath.Join(dir, path)
		if !task.own[resolvePath(full)] {
			if _, err := s.checkInner(ctx, task, full); err != nil {
				return err
			}
		}
		excluded = append(excluded, ":(exclude,literal,top)"+path)
	}

	add := []string{"add", "-A"}
	if len(excluded) > 0 {
		add = append(append(add, "--", "."), excluded...)
	}
	_, err = repo.run(ctx, add...)
	return err
}

// checkInner answers the head of a repository inside a task's folder, a
// submodule or a clone the run made, when removing it loses nothing: nothing
// uncommitted, and no commit its remote-tracking refs lack.
func (s workSaver) checkInner(ctx context.Context, task taskFolder, dir string) (string, error) {
	held, err := s.snapshot(ctx, task, dir, "")
	if err != nil {
		return "", fmt.Errorf("check the repository %s: %w", dir, err)
	}
	if held.unmerged || held.tree != held.headTree || held.staged != held.headTree {
		return "", fmt.Errorf("the repository %s has uncommitted work", dir)
	}

	repo, err := s.quiet(ctx, dir)
	if err != nil {
		return "", err
	}
	if err := repo.requirePushed(ctx, held.pending); err != nil {
		return "", err
	}
	return held.head, nil
}

// checkStartedRepositories checks the repository of every folder above a file
// git listed: one made where files were already tracked is in no listing of
// its own.
func (s workSaver) checkStartedRepositories(ctx context.Context, task taskFolder, dir string, files []string) error {
	seen := map[string]bool{".": true}
	for _, listed := range files {
		for parent := filepath.Dir(strings.TrimSuffix(listed, "/")); !seen[parent]; parent = filepath.Dir(parent) {
			seen[parent] = true
			full := filepath.Join(dir, parent)
			folder, err := isRealFolder(dir, parent)
			if err != nil {
				return err
			}
			if !folder || !present(filepath.Join(full, ".git")) || task.own[resolvePath(full)] {
				continue
			}
			if err := s.checkStarted(ctx, full); err != nil {
				return fmt.Errorf("check the repository %s: %w", full, err)
			}
		}
	}
	return nil
}

// replacedByRepositories answers those of the tracked paths, submodules aside,
// that are now a folder with a repository in it. git lists such a path as the
// file or link it was, and would add the repository unseen. A conflicted path
// is tracked several times over and answered once.
func replacedByRepositories(dir string, tracked, submodules []string) ([]string, error) {
	var replaced []string
	for _, path := range slices.Compact(tracked) {
		full := filepath.Join(dir, path)
		if info, err := os.Lstat(full); err == nil && !info.IsDir() {
			continue
		}
		folder, err := isRealFolder(dir, path)
		if err != nil {
			return nil, err
		}
		if folder && present(filepath.Join(full, ".git")) && !slices.Contains(submodules, path) {
			replaced = append(replaced, path)
		}
	}
	return replaced, nil
}

// isRealFolder says whether the path below dir is a folder that is reached
// through folders only. A file or a link on the way means that nothing of it is
// in dir any more.
func isRealFolder(dir, path string) (bool, error) {
	for part := range strings.SplitSeq(path, string(filepath.Separator)) {
		dir = filepath.Join(dir, part)
		info, err := os.Lstat(dir)
		if errors.Is(err, fs.ErrNotExist) {
			return false, nil
		}
		if err != nil {
			return false, err
		}
		if !info.IsDir() {
			return false, nil
		}
	}
	return true, nil
}

func (s workSaver) checkStarted(ctx context.Context, dir string) error {
	repo, err := s.quiet(ctx, dir)
	if err != nil {
		return err
	}
	found, err := repo.run(ctx, "rev-parse", "--path-format=absolute", "--show-toplevel", "--git-dir")
	if err != nil {
		return err
	}
	top, gitDir, _ := strings.Cut(found, "\n")
	if resolvePath(top) != resolvePath(dir) {
		return fmt.Errorf("%s holds a .git that is not its repository", dir)
	}
	pending, err := repo.pendingCommits(ctx, gitDir)
	if err != nil {
		return err
	}
	if err := s.checkModules(ctx, filepath.Join(gitDir, "modules")); err != nil {
		return err
	}
	return repo.requirePushed(ctx, pending)
}

// checkModules checks every submodule repository kept under dir, at any depth.
// They are deleted with the worktree's git folder, and a submodule that was
// removed or deinitialised has no files left that would show it. A folder with
// only a part of a repository is an error, as its commits cannot be read.
func (s workSaver) checkModules(ctx context.Context, dir string) error {
	hasHead, hasObjects := present(filepath.Join(dir, "HEAD")), present(filepath.Join(dir, "objects"))
	if hasHead != hasObjects {
		return fmt.Errorf("the submodule repository %s is damaged", dir)
	}
	if hasHead {
		repo, err := s.quiet(ctx, dir, "GIT_DIR="+dir, "GIT_WORK_TREE="+dir)
		if err != nil {
			return err
		}
		pending, err := repo.pendingCommits(ctx, dir)
		if err != nil {
			return err
		}
		if err := repo.requirePushed(ctx, pending); err != nil {
			return err
		}
		return s.checkModules(ctx, filepath.Join(dir, "modules"))
	}

	entries, err := os.ReadDir(dir)
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	for _, entry := range entries {
		if !entry.IsDir() {
			continue
		}
		if err := s.checkModules(ctx, filepath.Join(dir, entry.Name())); err != nil {
			return err
		}
	}
	return nil
}

type savedCommit struct {
	id      string
	tree    string
	parents []string
}

// keep puts what the snapshot holds, and no ref elsewhere reaches, on the
// saved branch and on branches beside it. The commits beside are put there
// before the saved branch moves. A saved branch is deleted only for a clean
// worktree whose head is reached by more than the bench's own branches, or a
// resume would go back to stale work. A worktree with changes, or one back at
// an earlier save, always has its work on the saved branch, even when a branch
// beside it holds the same commit.
func keep(ctx context.Context, task taskFolder, held snapshot, branch, taskID string) error {
	existing, err := task.clone.savedCommits(ctx, branch)
	if err != nil {
		return err
	}
	old := existing[branchRefs+branch]
	commit := func(tree string) (string, error) {
		var parents []string
		if held.head != "" {
			parents = []string{held.head}
		}
		holds := func(saved savedCommit) bool { return saved.tree == tree && slices.Equal(saved.parents, parents) }
		if old.id != "" && holds(old) {
			return old.id, nil
		}
		for _, saved := range existing {
			if holds(saved) {
				return saved.id, nil
			}
		}
		message := fmt.Sprintf("Unfinished work saved by the bench\n\nTask: %s\nHEAD was on: %s", taskID, cmp.Or(held.on, "no branch"))
		args := []string{"commit-tree", tree, "-m", message}
		for _, parent := range parents {
			args = append(args, "-p", parent)
		}
		return task.clone.run(ctx, args...)
	}

	tip := held.head
	if held.tree != held.headTree {
		if tip, err = commit(held.tree); err != nil {
			return err
		}
	}
	extras := held.pending
	if old.id != "" {
		extras = append(extras, old.id)
	}
	if held.staged != "" {
		unsaved, err := task.clone.holdsOwnVersion(ctx, held.staged, held.tree, held.headTree)
		if err != nil {
			return err
		}
		if unsaved {
			staged, err := commit(held.staged)
			if err != nil {
				return err
			}
			extras = append(extras, staged)
		}
	}

	for _, extra := range extras {
		reached, err := task.clone.reachable(ctx, extra, tip, branch)
		if err != nil {
			return err
		}
		if reached {
			continue
		}
		beside := branch + "-" + extra[:shortCommit]
		if err := task.move(ctx, branchRefs+beside, extra, ""); err != nil {
			return err
		}
	}

	superseded := held.tree == held.headTree
	if superseded && tip != "" {
		if superseded, err = task.clone.reachable(ctx, tip, "", branch, branch+"-*"); err != nil {
			return err
		}
	}
	switch {
	case superseded && old.id != "":
		return task.move(ctx, branchRefs+branch, "", old.id)
	case !superseded && tip != old.id:
		return task.move(ctx, branchRefs+branch, tip, old.id)
	}
	return nil
}

// keepLeftBehind puts the commits HEAD has been at that no ref reaches, such as
// amended ones, on the worktree's leftBehindRef: a commit with the newest of
// each line of them as parents, and what the ref held before. It runs after
// keep, whose branches count as reaching a commit.
func keepLeftBehind(ctx context.Context, task taskFolder, visited []string, branch, taskID string) error {
	var left []string
	for chunk := range slices.Chunk(visited, commitsPerCommand) {
		unreached, err := task.clone.unreached(ctx, chunk)
		if err != nil {
			return err
		}
		if len(unreached) == 0 {
			continue
		}
		independent, err := task.clone.run(ctx, append([]string{"merge-base", "--independent"}, append(left, unreached...)...)...)
		if err != nil {
			return err
		}
		left = strings.Fields(independent)
	}
	if len(left) == 0 {
		return nil
	}

	ref := leftBehindRef(branch)
	old, err := task.clone.run(ctx, "for-each-ref", "--format=%(objectname)", ref)
	if err != nil {
		return err
	}
	args := []string{"commit-tree", left[0] + "^{tree}", "-m", "Commits the worktree left behind\n\nTask: " + taskID}
	for _, parent := range left {
		args = append(args, "-p", parent)
	}
	if old != "" {
		args = append(args, "-p", old)
	}
	commit, err := task.clone.run(ctx, args...)
	if err != nil {
		return err
	}
	return task.move(ctx, ref, commit, old)
}

// move points the ref at commit, or deletes it for an empty commit, when it
// still is where it was: at old, or nowhere for an empty old.
func (t taskFolder) move(ctx context.Context, ref, commit, old string) error {
	if branch, isBranch := strings.CutPrefix(ref, branchRefs); isBranch && t.elsewhere[branch] {
		return fmt.Errorf("the branch %s is checked out outside the task's folder", branch)
	}
	args := []string{"update-ref", "--no-deref", ref, commit, old}
	if commit == "" {
		args = []string{"update-ref", "--no-deref", "-d", ref, old}
	}
	_, err := t.clone.run(ctx, args...)
	return err
}

// worktreeGitDirs answers the git folder that common keeps of each worktree, by
// the worktree's resolved path. One that does not say where its worktree is, is
// left out, as git leaves it out of its list.
func worktreeGitDirs(common string) (map[string]string, error) {
	kept := filepath.Join(common, "worktrees")
	entries, err := os.ReadDir(kept)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}

	gitDirs := map[string]string{}
	for _, entry := range entries {
		gitDir := filepath.Join(kept, entry.Name())
		if recorded := recordedPath(gitDir); recorded != "" {
			gitDirs[resolvePath(filepath.Dir(fromGitDir(gitDir, recorded)))] = gitDir
		}
	}
	return gitDirs, nil
}

// recordedPath is where a worktree's git folder says its .git file is, or empty
// when it does not say.
func recordedPath(gitDir string) string {
	content, err := readRegularFile(filepath.Join(gitDir, "gitdir"))
	if err != nil {
		return ""
	}
	return strings.TrimSpace(string(content))
}

// damagedRecord says whether gitDir is there but does not say where its
// worktree is. git names it after the worktree's folder, which is then all that
// tells whose it is.
func damagedRecord(gitDir string) bool {
	return present(gitDir) && recordedPath(gitDir) == ""
}

// fromGitDir is a path as a worktree's git folder records it, which may be
// relative to that folder. A git older than relative worktree paths lists them
// as they are recorded; as all these folders lie side by side, any of them will
// do as gitDir.
func fromGitDir(gitDir, path string) string {
	if filepath.IsAbs(path) {
		return path
	}
	return filepath.Join(gitDir, path)
}

func isBelow(path, folder string) bool {
	return strings.HasPrefix(path, folder+string(filepath.Separator))
}

// resolvePath is path with its links followed, as far as it exists, so that a
// folder that is gone still compares with what git recorded of it.
func resolvePath(path string) string {
	path = filepath.Clean(path)
	if resolved, err := filepath.EvalSymlinks(path); err == nil {
		return resolved
	}
	parent := filepath.Dir(path)
	if parent == path {
		return path
	}
	return filepath.Join(resolvePath(parent), filepath.Base(path))
}
