package tasks

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
)

const (
	pathsPerCommand   = 100
	unknownOptionExit = 129

	saverName  = "Dash bench"
	saverEmail = "bench@dash.invalid"
)

var commitID = regexp.MustCompile(`^[0-9a-f]{40,64}$`)

// quietRepo runs git in one folder with everything its repository could have
// git run turned off, save for filters in one that withoutHooks answers.
type quietRepo struct {
	saver workSaver
	dir   string
	env   []string
}

// quiet reads which filters and hooks the repository at dir configures and
// answers a quietRepo that turns them, and git's other ways of running
// programs, off. The settings are passed in the environment, so that the git
// that git itself starts has them too. extra is added to the environment.
func (s workSaver) quiet(ctx context.Context, dir string, extra ...string) (quietRepo, error) {
	settings := [][2]string{
		{"core.hooksPath", os.DevNull},
		{"core.fsmonitor", "false"},
		{"core.untrackedCache", "false"},
		{"core.splitIndex", "false"},
		{"core.sparseCheckout", "false"},
		{"core.safecrlf", "false"},
		{"commit.gpgSign", "false"},
	}
	repo := quietRepo{saver: s, dir: dir, env: append(quietEnvironment(settings), extra...)}

	filters, err := repo.configured(ctx, "filter")
	if err != nil {
		return quietRepo{}, err
	}
	for _, named := range filters {
		settings = append(settings,
			[2]string{named + "clean", ""}, [2]string{named + "smudge", ""},
			[2]string{named + "process", ""}, [2]string{named + "required", "false"})
	}
	hooks, err := repo.configured(ctx, "hook")
	if err != nil {
		return quietRepo{}, err
	}
	for _, named := range hooks {
		settings = append(settings, [2]string{named + "enabled", "false"})
	}
	repo.env = append(quietEnvironment(settings), extra...)
	return repo, nil
}

// withoutHooks answers a quietRepo at dir that runs the repository's filters,
// as an ordinary checkout does, but no hook or file system monitor. Its commands
// also reach the files a sparse checkout leaves out.
func (s workSaver) withoutHooks(ctx context.Context, dir string) (quietRepo, error) {
	settings := [][2]string{
		{"core.hooksPath", os.DevNull},
		{"core.fsmonitor", "false"},
		{"core.sparseCheckout", "false"},
	}
	repo := quietRepo{saver: s, dir: dir, env: configEnvironment(settings)}
	hooks, err := repo.configured(ctx, "hook")
	if err != nil {
		return quietRepo{}, err
	}
	for _, named := range hooks {
		settings = append(settings, [2]string{named + "enabled", "false"})
	}
	repo.env = configEnvironment(settings)
	return repo, nil
}

// configured answers the prefix, such as `hook.<name>.`, of every setting the
// repository has of the kind section.
func (r quietRepo) configured(ctx context.Context, section string) ([]string, error) {
	keys, err := r.list(ctx, "config", "-z", "--name-only", "--get-regexp", `^`+section+`\.`)
	if exitCode(err) == 1 {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var named []string
	for _, key := range keys {
		if last := strings.LastIndex(key, "."); last > len(section) {
			named = append(named, key[:last+1])
		}
	}
	return named, nil
}

func quietEnvironment(settings [][2]string) []string {
	return append(configEnvironment(settings), "GIT_NO_LAZY_FETCH=1",
		"GIT_AUTHOR_NAME="+saverName, "GIT_AUTHOR_EMAIL="+saverEmail,
		"GIT_COMMITTER_NAME="+saverName, "GIT_COMMITTER_EMAIL="+saverEmail)
}

func configEnvironment(settings [][2]string) []string {
	env := append(slices.Clone(gitEnvironment), "GIT_LITERAL_PATHSPECS=0", "GIT_CONFIG_COUNT="+strconv.Itoa(len(settings)))
	for i, setting := range settings {
		env = append(env,
			"GIT_CONFIG_KEY_"+strconv.Itoa(i)+"="+setting[0],
			"GIT_CONFIG_VALUE_"+strconv.Itoa(i)+"="+setting[1])
	}
	return env
}

// withIndex is r working on the index file at path.
func (r quietRepo) withIndex(path string) quietRepo {
	r.env = append(slices.Clone(r.env), "GIT_INDEX_FILE="+path)
	return r
}

// output answers all that git printed, however much.
func (r quietRepo) output(ctx context.Context, args ...string) (string, error) {
	full := append([]string{"-c", "credential.interactive=never", "-C", r.dir}, args...)
	var printed bytes.Buffer
	stderr, err := r.saver.git.Stream(ctx, r.env, &printed, r.saver.program, full...)
	if err != nil {
		command := args[slices.IndexFunc(args, func(arg string) bool { return !strings.HasPrefix(arg, "--git-dir=") })]
		return "", fmt.Errorf("git %s in %s: %w: %s", command, r.dir, err, boundedText(stderr, maxGitStderr))
	}
	return printed.String(), nil
}

func (r quietRepo) run(ctx context.Context, args ...string) (string, error) {
	printed, err := r.output(ctx, args...)
	return strings.TrimSuffix(printed, "\n"), err
}

// list answers the NUL-ended items git printed, untrimmed.
func (r quietRepo) list(ctx context.Context, args ...string) ([]string, error) {
	printed, err := r.output(ctx, args...)
	if err != nil || printed == "" {
		return nil, err
	}
	return strings.Split(strings.TrimSuffix(printed, "\x00"), "\x00"), nil
}

// worktrees answers the clone's worktree list. A git too old to end its lines
// with NUL is asked for plain lines.
func (r quietRepo) worktrees(ctx context.Context) ([]listedWorktree, error) {
	lines, err := r.list(ctx, "worktree", "list", "--porcelain", "-z")
	if exitCode(err) == unknownOptionExit {
		var printed string
		printed, err = r.run(ctx, "worktree", "list", "--porcelain")
		lines = strings.Split(printed, "\n")
	}
	if err != nil {
		return nil, err
	}

	var listed []listedWorktree
	for _, line := range lines {
		name, value, _ := strings.Cut(line, " ")
		if name == "worktree" {
			listed = append(listed, listedWorktree{path: value})
			continue
		}
		if len(listed) == 0 {
			continue
		}
		switch name {
		case "HEAD":
			listed[len(listed)-1].head = value
		case "branch":
			listed[len(listed)-1].branch = strings.TrimPrefix(value, branchRefs)
		}
	}
	return listed, nil
}

// headCommit answers the commit HEAD is at and its tree. A branch with no
// commit yet answers no commit and the empty tree.
func (r quietRepo) headCommit(ctx context.Context) (commit, tree string, err error) {
	commit, err = r.run(ctx, "rev-parse", "-q", "--verify", "HEAD^{commit}")
	if err == nil {
		tree, err = r.run(ctx, "rev-parse", "--verify", commit+"^{tree}")
		return commit, tree, err
	}

	ref, refErr := r.run(ctx, "symbolic-ref", "-q", "HEAD")
	if refErr != nil {
		return "", "", errors.Join(err, refErr)
	}
	existing, refErr := r.run(ctx, "for-each-ref", "--format=%(refname)", ref)
	if refErr != nil || existing != "" {
		return "", "", errors.Join(err, refErr)
	}
	tree, err = r.run(ctx, "mktree")
	return "", tree, err
}

func (r quietRepo) currentBranch(ctx context.Context) (string, error) {
	branch, err := r.run(ctx, "symbolic-ref", "-q", "--short", "HEAD")
	if exitCode(err) == 1 {
		return "", nil
	}
	return branch, err
}

// pendingCommits answers the commits named by the refs of the worktree alone
// and by the files of its git folder.
func (r quietRepo) pendingCommits(ctx context.Context, gitDir string) ([]string, error) {
	var commits []string
	listed, err := r.run(ctx, "--git-dir="+gitDir, "for-each-ref", "--format=%(objectname)", "refs/worktree", "refs/rewritten")
	if err != nil {
		return nil, err
	}
	commits = strings.Fields(listed)

	for _, name := range pendingFiles {
		content, err := readRegularFile(filepath.Join(gitDir, name))
		if errors.Is(err, fs.ErrNotExist) {
			continue
		}
		if err != nil {
			return nil, err
		}
		for id := range strings.FieldsSeq(string(content)) {
			if !commitID.MatchString(id) {
				continue
			}
			commit, err := r.run(ctx, "rev-parse", "-q", "--verify", id+"^{commit}")
			if exitCode(err) == 1 {
				continue
			}
			if err != nil {
				return nil, err
			}
			commits = append(commits, commit)
		}
	}
	return commits, nil
}

// savedCommits answers the commits of the saved branch and of those beside it,
// by ref.
func (r quietRepo) savedCommits(ctx context.Context, branch string) (map[string]savedCommit, error) {
	listed, err := r.run(ctx, "for-each-ref", "--format=%(refname) %(objectname) %(tree) %(parent)",
		branchRefs+branch, branchRefs+branch+"-*")
	if err != nil {
		return nil, err
	}
	commits := map[string]savedCommit{}
	for line := range strings.SplitSeq(listed, "\n") {
		if fields := strings.Fields(line); len(fields) >= 3 {
			commits[fields[0]] = savedCommit{id: fields[1], tree: fields[2], parents: slices.Clip(fields[3:])}
		}
	}
	return commits, nil
}

// holdsOwnVersion says whether tree has, at some path, a version that none of
// others has there. A path tree merely lacks holds no content.
func (r quietRepo) holdsOwnVersion(ctx context.Context, tree string, others ...string) (bool, error) {
	var own map[string]bool
	for _, other := range others {
		changed, err := r.list(ctx, "diff-tree", "-r", "-z", "--name-only", "--no-renames",
			"--ignore-submodules=none", "--diff-filter=d", other, tree)
		if err != nil {
			return false, err
		}
		differs := map[string]bool{}
		for _, path := range changed {
			if own == nil || own[path] {
				differs[path] = true
			}
		}
		own = differs
	}
	return len(own) > 0, nil
}

// reachable says whether commit is reached by tip, when there is one, or by a
// branch matching none of except, a tag or a remote-tracking ref.
func (r quietRepo) reachable(ctx context.Context, commit, tip string, except ...string) (bool, error) {
	args := []string{"rev-list", "-n", "1", commit, "--not"}
	if tip != "" {
		args = append(args, tip)
	}
	for _, pattern := range except {
		args = append(args, "--exclude="+pattern)
	}
	missing, err := r.run(ctx, append(args, "--branches", "--tags", "--remotes")...)
	return missing == "", err
}

// reflogCommits answers the commits HEAD's reflog in gitDir names, none when it
// has no reflog. git walks no reflog of a branch with no commit yet, so then
// the file is read; its commits may be gone.
func (r quietRepo) reflogCommits(ctx context.Context, gitDir string, born bool) ([]string, error) {
	var named []string
	if born {
		listed, err := r.run(ctx, "--git-dir="+gitDir, "rev-list", "--walk-reflogs", "HEAD")
		if err != nil {
			return nil, err
		}
		named = strings.Fields(listed)
	} else {
		content, err := readRegularFile(filepath.Join(gitDir, "logs", "HEAD"))
		if err != nil && (!errors.Is(err, fs.ErrNotExist) || present(filepath.Join(gitDir, "reftable"))) {
			return nil, fmt.Errorf("read the reflog of a branch with no commit: %w", err)
		}
		for line := range strings.SplitSeq(string(content), "\n") {
			if fields := strings.Fields(line); len(fields) > 1 && commitID.MatchString(fields[1]) && strings.Trim(fields[1], "0") != "" {
				named = append(named, fields[1])
			}
		}
	}
	slices.Sort(named)
	return slices.Compact(named), nil
}

// unreached answers those of commits that no branch, tag, remote-tracking ref or
// leftBehindRef reaches. One that is gone is left out.
func (r quietRepo) unreached(ctx context.Context, commits []string) ([]string, error) {
	args := append([]string{"rev-list", "--ignore-missing"}, commits...)
	listed, err := r.run(ctx, append(args, "--not", "--branches", "--tags", "--remotes", "--glob=refs/"+savedBranchPrefix+"*")...)
	if err != nil {
		return nil, err
	}
	missing := map[string]bool{}
	for commit := range strings.FieldsSeq(listed) {
		missing[commit] = true
	}
	var unreached []string
	for _, commit := range commits {
		if missing[commit] {
			unreached = append(unreached, commit)
		}
	}
	return unreached, nil
}

// requirePushed fails when a repository whose work cannot be saved holds a
// commit its remote-tracking refs lack: one of its refs, stashes and reflogs
// included, or of pending.
func (r quietRepo) requirePushed(ctx context.Context, pending []string) error {
	args := append([]string{"rev-list", "-n", "1", "--all", "--reflog"}, pending...)
	unpushed, err := r.run(ctx, append(args, "--not", "--remotes")...)
	if err != nil {
		return err
	}
	if unpushed != "" {
		return fmt.Errorf("the repository %s has commits that are not pushed", r.dir)
	}
	return nil
}

// showHiddenEdits clears the marks that have git not look at a file that is
// there, so an edit of one is not lost. A file left out of the worktree keeps
// its mark, or it would be saved as deleted.
func (r quietRepo) showHiddenEdits(ctx context.Context, dir string) error {
	listed, err := r.list(ctx, "ls-files", "-v", "-z")
	if err != nil {
		return err
	}
	var marked []string
	for _, line := range listed {
		tag, path, found := strings.Cut(line, " ")
		hidden := tag == "S" || tag != strings.ToUpper(tag)
		if found && hidden && present(filepath.Join(dir, path)) {
			marked = append(marked, path)
		}
	}
	for chunk := range slices.Chunk(slices.Compact(marked), pathsPerCommand) {
		for _, mark := range []string{"--no-assume-unchanged", "--no-skip-worktree"} {
			if _, err := r.run(ctx, append([]string{"update-index", mark, "--"}, chunk...)...); err != nil {
				return err
			}
		}
	}
	return nil
}

// writeSettledTree writes the tree of r's index after settling its conflicts:
// each conflicted path is as the tree saved has it, or gone when saved has none,
// and every other entry stays.
func (r quietRepo) writeSettledTree(ctx context.Context, conflicted []string, saved string) (string, error) {
	listed, err := r.list(ctx, "ls-tree", "-r", "-z", "--full-tree", saved)
	if err != nil {
		return "", err
	}
	unsettled := make(map[string]bool, len(conflicted))
	for _, path := range conflicted {
		unsettled[path] = true
	}
	var settled []string
	for _, line := range listed {
		meta, path, _ := strings.Cut(line, "\t")
		if !unsettled[path] {
			continue
		}
		fields := strings.Fields(meta)
		if len(fields) != 3 {
			return "", fmt.Errorf("read the tree %s: unexpected entry %q", saved, line)
		}
		settled = append(settled, "--cacheinfo", fields[0]+","+fields[2]+","+path)
	}

	for chunk := range slices.Chunk(conflicted, pathsPerCommand) {
		if _, err := r.run(ctx, append([]string{"update-index", "--force-remove", "--"}, chunk...)...); err != nil {
			return "", err
		}
	}
	for chunk := range slices.Chunk(settled, 2*pathsPerCommand) {
		if _, err := r.run(ctx, append([]string{"update-index", "--add"}, chunk...)...); err != nil {
			return "", err
		}
	}
	return r.run(ctx, "write-tree")
}

// copyFile copies the content of the file at from to the file at to.
func copyFile(from, to string) error {
	content, err := readRegularFile(from)
	if err != nil {
		return err
	}
	return os.WriteFile(to, content, 0o600)
}

// copyIndex copies the worktree's index to path with its time, and answers
// whether there was one to copy.
func copyIndex(ctx context.Context, repo quietRepo, path string) (bool, error) {
	index, err := repo.run(ctx, "rev-parse", "--git-path", "index")
	if err != nil {
		return false, err
	}
	if !filepath.IsAbs(index) {
		index = filepath.Join(repo.dir, index)
	}
	info, err := os.Stat(index)
	if errors.Is(err, fs.ErrNotExist) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	content, err := readRegularFile(index)
	if err != nil {
		return false, err
	}
	if err := os.WriteFile(path, content, 0o600); err != nil {
		return false, err
	}
	return true, os.Chtimes(path, info.ModTime(), info.ModTime())
}

// exitCode is the code a program ended with, or zero when err does not say.
func exitCode(err error) int {
	if exit, ok := errors.AsType[*exec.ExitError](err); ok {
		return exit.ExitCode()
	}
	return 0
}
