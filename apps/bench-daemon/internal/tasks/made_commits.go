package tasks

import (
	"context"
	"errors"
	"maps"
	"slices"
	"strings"
	"time"
	"unicode"
)

const (
	remoteRefs = "refs/remotes/"

	// namingLimit is how long finding the branches a task made may take.
	namingLimit = 30 * time.Second
	// maxMadeRefs bounds the branches kept in the ledger, and maxShownBranch the
	// characters of one in a message.
	maxMadeRefs    = 20
	maxShownBranch = 100
)

// MadeCommits is where the commits a task made in its folder are, apart from
// the branches the bench saved for it.
type MadeCommits struct {
	// Refs are the branches with a commit the task made, the one it was last on
	// first. A remote-tracking one is there only for commits on no other branch
	// here.
	Refs []string `json:"refs,omitempty"`
	// Unnamed says there is nothing in Refs though the task made commits that are
	// on no saved branch either, or that git kept no full record of what it did.
	Unnamed bool `json:"unnamed,omitempty"`
}

// after adds what an earlier folder of the task had made.
func (m MadeCommits) after(earlier *MadeCommits) *MadeCommits {
	if earlier != nil {
		for _, ref := range earlier.Refs {
			if !slices.Contains(m.Refs, ref) {
				m.Refs = append(m.Refs, ref)
			}
		}
		m.Unnamed = m.Unnamed || earlier.Unnamed
	}
	m.Refs = m.Refs[:min(len(m.Refs), maxMadeRefs)]
	return &m
}

// madeCommits finds where the commits made in the worktree at folder, and in
// those of the clone below it, are. A commit counts as made there when the
// worktree's reflog says that HEAD came to it by making it, and not by a
// checkout, a reset or a fast-forward: those lead to commits of the base or of
// the owner. A branch counts when it has such a commit and was checked out when
// one was made, or ends at one. The folder must still be there or git's record
// of it, and is not opened.
func (s workSaver) madeCommits(ctx context.Context, clone, folder, taskID string) (MadeCommits, error) {
	quiet, err := s.quiet(ctx, clone)
	if err != nil {
		return MadeCommits{}, err
	}
	common, err := quiet.run(ctx, "rev-parse", "--path-format=absolute", "--git-common-dir")
	if err != nil {
		return MadeCommits{}, err
	}
	gitDirs, err := worktreeGitDirs(resolvePath(common))
	if err != nil {
		return MadeCommits{}, err
	}

	root := resolvePath(folder)
	var history headHistory
	isComplete := gitDirs[root] != ""
	for _, path := range slices.Sorted(maps.Keys(gitDirs)) {
		if path != root && !isBelow(path, root) {
			continue
		}
		read, err := quiet.headHistory(ctx, gitDirs[path])
		if ctx.Err() != nil {
			return MadeCommits{}, ctx.Err()
		}
		if err != nil {
			isComplete = false
			continue
		}
		history.commits = append(history.commits, read.commits...)
		history.workedOn = append(history.workedOn, read.workedOn...)
	}
	if len(history.commits) == 0 {
		return MadeCommits{Unnamed: !isComplete}, nil
	}

	slices.Sort(history.commits)
	history.commits = slices.Compact(history.commits)
	made := MadeCommits{Unnamed: !isComplete}
	if made.Refs, err = quiet.refsOf(ctx, history, taskID); err != nil || len(made.Refs) > 0 {
		return made, err
	}
	saved, err := quiet.savedCommits(ctx, savedBranch(taskID))
	if err != nil {
		return MadeCommits{}, err
	}
	for chunk := range slices.Chunk(history.commits, commitsPerCommand) {
		args := slices.Concat([]string{"rev-list", "-n", "1"}, chunk, []string{"--not"}, slices.Sorted(maps.Keys(saved)))
		missing, err := quiet.run(ctx, args...)
		if err != nil {
			return MadeCommits{}, err
		}
		made.Unnamed = made.Unnamed || missing != ""
	}
	return made, nil
}

func (m MadeCommits) isEmpty() bool { return len(m.Refs) == 0 && !m.Unnamed }

var errNoHistory = errors.New("git kept no record of what was done in the folder")

// headHistory is what the reflog of a worktree's HEAD says was done there.
type headHistory struct {
	// commits are those made there.
	commits []string
	// workedOn are the branches checked out when one was made, the last first.
	workedOn []string
}

// headHistory reads the reflog of HEAD in gitDir, which a clone set to keep none
// does not have.
func (r quietRepo) headHistory(ctx context.Context, gitDir string) (headHistory, error) {
	printed, err := r.run(ctx, "--git-dir="+gitDir, "log", "--walk-reflogs", "--no-show-signature", "--format=%H %gs", "HEAD")
	if err != nil {
		return headHistory{}, err
	}
	if printed == "" {
		return headHistory{}, errNoHistory
	}

	var history headHistory
	var on string
	for _, line := range slices.Backward(strings.Split(printed, "\n")) {
		commit, action, _ := strings.Cut(line, " ")
		if from, to, renamed := renamedBranch(action); renamed {
			on = to
			for i, branch := range history.workedOn {
				if branch == from {
					history.workedOn[i] = to
				}
			}
			continue
		}
		if moved, isCheckout := strings.CutPrefix(action, "checkout: moving from "); isCheckout {
			_, on, _ = strings.Cut(moved, " to ")
			continue
		}
		_, branch, isBack := strings.Cut(action, "(finish): returning to "+branchRefs)
		switch {
		case makesCommit(action):
			history.commits = append(history.commits, commit)
		case isBack:
			on = branch
		default:
			continue
		}
		if on != "" && len(history.commits) > 0 {
			history.workedOn = append(slices.DeleteFunc(history.workedOn, func(branch string) bool { return branch == on }), on)
		}
	}
	slices.Reverse(history.workedOn)
	return history, nil
}

func renamedBranch(action string) (from, to string, renamed bool) {
	names, isRename := strings.CutPrefix(action, "Branch: renamed "+branchRefs)
	from, to, found := strings.Cut(names, " to "+branchRefs)
	return from, to, isRename && found
}

// makesCommit says whether what git wrote in HEAD's reflog tells of a commit
// that was made there, rather than of HEAD going to one that was there already.
// An action git has no fixed words for counts as making one.
func makesCommit(action string) bool {
	if strings.HasPrefix(action, "commit") {
		return true
	}
	if action == "" || strings.HasSuffix(strings.ToLower(action), ": fast-forward") {
		return false
	}
	for _, start := range []string{"checkout:", "reset:", "clone:", "Branch:", "branch:", "rebase: checkout ", "rebase finished:", "am --abort", "initial pull"} {
		if strings.HasPrefix(action, start) {
			return false
		}
	}
	command, _, _ := strings.Cut(action, ":")
	for _, step := range []string{"(start)", "(finish)", "(abort)"} {
		if strings.HasSuffix(command, step) {
			return false
		}
	}
	return true
}

// refsOf answers the branches the commits of history are on, as MadeCommits
// holds them. The branches the bench saves the task's work on are left out.
func (r quietRepo) refsOf(ctx context.Context, history headHistory, taskID string) ([]string, error) {
	tips := map[string]string{}
	var holding []string
	for chunk := range slices.Chunk(history.commits, commitsPerCommand) {
		args := []string{"for-each-ref", "--format=%(refname) %(objectname) %(symref)"}
		for _, commit := range chunk {
			args = append(args, "--contains="+commit)
		}
		listed, err := r.run(ctx, append(args, branchRefs, remoteRefs)...)
		if err != nil {
			return nil, err
		}
		for line := range strings.SplitSeq(listed, "\n") {
			fields := strings.Fields(line)
			if len(fields) != 2 || tips[fields[0]] != "" || isSavedRef(fields[0], taskID) {
				continue
			}
			tips[fields[0]] = fields[1]
			holding = append(holding, fields[0])
		}
	}

	var made []string
	for _, branch := range history.workedOn {
		if ref := branchRefs + branch; tips[ref] != "" && !slices.Contains(made, ref) {
			made = append(made, ref)
		}
	}
	endsAtOne := func(ref string) bool { _, found := slices.BinarySearch(history.commits, tips[ref]); return found }
	for _, ref := range holding {
		if strings.HasPrefix(ref, branchRefs) && endsAtOne(ref) && !slices.Contains(made, ref) {
			made = append(made, ref)
		}
	}
	made = made[:min(len(made), maxMadeRefs)]

	var checked int
	for _, ref := range holding {
		if !strings.HasPrefix(ref, remoteRefs) || !endsAtOne(ref) || checked == maxMadeRefs {
			continue
		}
		checked++
		missing, err := r.run(ctx, slices.Concat([]string{"rev-list", "-n", "1", tips[ref], "--not"}, made)...)
		if err != nil {
			return nil, err
		}
		if missing != "" {
			made = append(made, ref)
		}
	}
	return made, nil
}

func isSavedRef(ref, taskID string) bool {
	saved := branchRefs + savedBranch(taskID)
	return ref == saved || strings.HasPrefix(ref, saved+"-")
}

// branchNames are the refs as `git branch --all` names them.
func branchNames(refs []string) []string {
	var names []string
	for _, ref := range refs {
		names = append(names, strings.TrimPrefix(strings.TrimPrefix(ref, branchRefs), remoteRefs))
	}
	return names
}

// shownBranch is a branch's name for a message: without characters that do not
// show, and cut to a length.
func shownBranch(name string) string {
	runes := []rune(strings.Map(func(r rune) rune {
		if !unicode.IsGraphic(r) {
			return -1
		}
		return r
	}, name))
	if len(runes) <= maxShownBranch {
		return string(runes)
	}
	return string(runes[:maxShownBranch]) + "..."
}
