package tasks

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
)

const (
	noFileMode     = "000000"
	benchCommitter = saverName + " <" + saverEmail + ">"
)

// addWorktree adds a worktree of the clone at dir, detached at start. When
// start is the branch a chat's work was saved on, the worktree starts at the
// last ordinary commit below it, and the saved files come back as uncommitted
// changes. The bench saves without running filters, so its commits can hold
// decrypted or whole Git LFS content, and a run that had one in its history
// would publish it with its next push.
func (g *GitWorkspaces) addWorktree(ctx context.Context, clone, dir, start string) error {
	branch, isSaved := strings.CutPrefix(start, branchRefs)
	if !isSaved {
		_, err := g.git(ctx, clone, "worktree", "add", "--detach", dir, start)
		return err
	}
	err := within(ctx, cmp.Or(g.ResumeLimit, defaultResumeLimit), func(ctx context.Context) error {
		return g.resumeSavedWork(ctx, clone, dir, start)
	})
	if err != nil {
		return fmt.Errorf("the saved work is still on the branch %s, but could not be brought back: %w", branch, err)
	}
	return nil
}

func (g *GitWorkspaces) resumeSavedWork(ctx context.Context, clone, dir, branch string) error {
	saved, err := g.git(ctx, clone, "rev-parse", "--verify", branch+"^{commit}")
	if err != nil {
		return err
	}
	defaultRef := ""
	defaultBranch, defaultErr := g.defaultBranch(ctx, clone)
	if defaultErr == nil {
		defaultRef = "refs/remotes/" + remoteName + "/" + defaultBranch
	}
	start, err := g.ordinaryCommit(ctx, clone, saved, defaultRef)
	if err != nil {
		return err
	}
	if start == "" {
		if defaultErr != nil {
			return defaultErr
		}
		if start, err = g.git(ctx, clone, "rev-parse", "--verify", defaultRef+"^{commit}"); err != nil {
			return err
		}
	}

	saver := workSaver{git: g.Git, program: g.program()}
	ordinary := quietRepo{saver: saver, dir: clone, env: gitEnvironment}
	if _, err := ordinary.run(ctx, "worktree", "add", "--detach", dir, start); err != nil {
		return err
	}
	if start == saved {
		return nil
	}
	repo, err := saver.withoutHooks(ctx, dir)
	if err != nil {
		return err
	}
	return repo.bringBack(ctx, start, saved)
}

// ordinaryCommit answers the first commit from tip down that the bench did not
// make and that has none of the bench's in its history, or nothing when there
// is no such commit. The task can have put commits of its own on one of the
// bench's, by checking the saved branch out. What defaultRef reaches does not
// count: every worktree of the clone has it. An empty or missing defaultRef
// reaches nothing.
func (g *GitWorkspaces) ordinaryCommit(ctx context.Context, clone, tip, defaultRef string) (string, error) {
	for commit := tip; commit != ""; {
		described, err := g.git(ctx, clone, "rev-list", "--max-count=1", "--format=%cn <%ce>%n%P", commit)
		if err != nil {
			return "", err
		}
		lines := append(strings.Split(described, "\n"), "", "")
		committer, parents := lines[1], lines[2]

		if committer != benchCommitter {
			args := []string{"rev-list", "--max-count=1", "--ignore-missing", "--fixed-strings", "--committer=" + benchCommitter, commit}
			if defaultRef != "" {
				args = append(args, "--not", defaultRef)
			}
			below, err := g.git(ctx, clone, args...)
			if err != nil {
				return "", err
			}
			if below == "" {
				return commit, nil
			}
		}
		commit, _, _ = strings.Cut(parents, " ")
	}
	return "", nil
}

// savedChange is a path at which the saved commit differs from the one the
// worktree starts at. A mode is noFileMode where a commit has nothing.
type savedChange struct {
	path             string
	oldMode, newMode string
	newID            string
}

func (c savedChange) hadFile() bool { return c.oldMode != noFileMode && c.oldMode != gitlinkMode }

func (c savedChange) hasFile() bool { return c.newMode != noFileMode && c.newMode != gitlinkMode }

// bringBack makes the files of r, a worktree just made at start, those of the
// commit saved. Files are changed in the folder only, with the repository's
// filters, so that a commit of them is filtered as any other. What the folder
// cannot show goes in the index: the pointers of submodules, and that a new
// file is there although it is ignored, which the next save would leave out.
// Files are deleted before others are written, as on a disk that ignores case
// a deleted name can be that of a new file.
func (r quietRepo) bringBack(ctx context.Context, start, saved string) error {
	changes, err := r.savedChanges(ctx, start, saved)
	if err != nil {
		return err
	}
	if err := r.unhide(ctx, changes); err != nil {
		return err
	}

	var gone, back []string
	for _, change := range changes {
		switch {
		case change.hasFile():
			back = append(back, change.path)
		case change.hadFile():
			gone = append(gone, change.path)
		}
	}
	for _, paths := range [][]string{gone, back} {
		if err := r.restoreFiles(ctx, saved, paths); err != nil {
			return err
		}
	}
	if err := r.restorePointers(ctx, changes); err != nil {
		return err
	}
	return r.noteIgnoredFiles(ctx, back)
}

func (r quietRepo) savedChanges(ctx context.Context, start, saved string) ([]savedChange, error) {
	listed, err := r.list(ctx, "diff-tree", "-r", "-z", "--raw", "--no-abbrev", "--no-renames", "--ignore-submodules=none", start, saved)
	if err != nil {
		return nil, err
	}
	var changes []savedChange
	for entry := range slices.Chunk(listed, 2) {
		fields := strings.Fields(strings.TrimPrefix(entry[0], ":"))
		if len(entry) != 2 || len(fields) != 5 {
			return nil, fmt.Errorf("compare %s with %s: unexpected entry %q", start, saved, entry)
		}
		changes = append(changes, savedChange{path: entry[1], oldMode: fields[0], newMode: fields[1], newID: fields[3]})
	}
	return changes, nil
}

// unhide clears the mark of each changed file that a sparse checkout left out,
// or git would not show its change, nor a deletion be saved again.
func (r quietRepo) unhide(ctx context.Context, changes []savedChange) error {
	changed := map[string]bool{}
	for _, change := range changes {
		changed[change.path] = true
	}
	listed, err := r.list(ctx, "ls-files", "-v", "-z")
	if err != nil {
		return err
	}
	var hidden []string
	for _, line := range listed {
		if tag, path, _ := strings.Cut(line, " "); strings.EqualFold(tag, "S") && changed[path] {
			hidden = append(hidden, path)
		}
	}
	return r.runOnPaths(ctx, hidden, "update-index", "--no-skip-worktree", "--")
}

// restoreFiles makes what the folder has at paths what the commit saved has
// there, or nothing. The index stays as it is.
func (r quietRepo) restoreFiles(ctx context.Context, saved string, paths []string) error {
	if len(paths) == 0 {
		return nil
	}
	list, err := os.CreateTemp("", "dash-paths-*")
	if err != nil {
		return err
	}
	defer func() { _ = os.Remove(list.Name()) }()
	_, err = list.WriteString(strings.Join(literalPaths(paths), "\x00"))
	if err := errors.Join(err, list.Close()); err != nil {
		return err
	}
	_, err = r.run(ctx, "restore", "--source="+saved, "--worktree", "--ignore-skip-worktree-bits", "--no-recurse-submodules",
		"--pathspec-from-file="+list.Name(), "--pathspec-file-nul")
	return err
}

// restorePointers puts changed submodule pointers in the index, with an empty
// folder for each as in a fresh checkout, as git takes a missing one for a
// deleted submodule.
func (r quietRepo) restorePointers(ctx context.Context, changes []savedChange) error {
	for _, change := range changes {
		switch {
		case change.newMode == gitlinkMode:
			pointer := gitlinkMode + "," + change.newID + "," + change.path
			if _, err := r.run(ctx, "update-index", "--add", "--replace", "--cacheinfo", pointer); err != nil {
				return err
			}
			if err := os.MkdirAll(filepath.Join(r.dir, change.path), 0o755); err != nil {
				return err
			}
		case change.oldMode == gitlinkMode && change.newMode == noFileMode:
			if _, err := r.run(ctx, "update-index", "--force-remove", "--", change.path); err != nil {
				return err
			}
			if err := removeEmptyFolders(r.dir, change.path); err != nil {
				return err
			}
		}
	}
	return nil
}

// removeEmptyFolders removes the folder at path below dir, and then each folder
// above it that is left empty, up to dir. It follows no link.
func removeEmptyFolders(dir, path string) error {
	for ; path != "."; path = filepath.Dir(path) {
		folder, err := isRealFolder(dir, path)
		if err != nil || !folder {
			return err
		}
		full := filepath.Join(dir, path)
		if entries, err := os.ReadDir(full); err != nil || len(entries) > 0 {
			return err
		}
		if err := os.Remove(full); err != nil {
			return err
		}
	}
	return nil
}

// noteIgnoredFiles has the index know, without their content, those of the
// restored files that are untracked and ignored: the task had added them.
func (r quietRepo) noteIgnoredFiles(ctx context.Context, restored []string) error {
	ignored, err := r.list(ctx, "ls-files", "-o", "-i", "--exclude-standard", "-z")
	if err != nil || len(ignored) == 0 {
		return err
	}
	isRestored := map[string]bool{}
	for _, path := range restored {
		isRestored[path] = true
	}
	ignored = slices.DeleteFunc(ignored, func(path string) bool { return !isRestored[path] })
	return r.runOnPaths(ctx, literalPaths(ignored), "add", "--intent-to-add", "--force", "--")
}

// runOnPaths runs git with args and then paths, in as many runs as they take.
func (r quietRepo) runOnPaths(ctx context.Context, paths []string, args ...string) error {
	for chunk := range slices.Chunk(paths, pathsPerCommand) {
		if _, err := r.run(ctx, slices.Concat(args, chunk)...); err != nil {
			return err
		}
	}
	return nil
}

func literalPaths(paths []string) []string {
	literal := make([]string, len(paths))
	for i, path := range paths {
		literal[i] = ":(literal)" + path
	}
	return literal
}
