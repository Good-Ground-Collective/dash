package tasks

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/atomicfile"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/missions"
)

const (
	// knownClonesFileName has a dot, which no task's folder under Root can.
	knownClonesFileName = "clones.json"
	knownClonesLimit    = 50
	cloneCheckLimit     = 10 * time.Second
	seeClonesEvery      = time.Minute
)

// knownClone is a clone one of the owner's missions was seen in, and the GitHub
// repository its origin named then, as owner/name.
type knownClone struct {
	Clone      string `json:"clone"`
	Repository string `json:"repository"`
}

type knownClonesFile struct {
	Clones []knownClone `json:"clones"`
}

// SeeClones remembers the clones the open missions are in, so that a task can
// still find one after its mission has ended. They go to the front of the list,
// which holds the most recently seen first and at most 50. Only the bench-wide
// mission records are read, which the owner's own sessions write, and nothing
// inside Root is remembered, since that is a task's. It is not for calling from
// two goroutines at once.
func (g *GitWorkspaces) SeeClones(ctx context.Context) error {
	known, corrupt, err := g.knownClones()
	if err != nil {
		return err
	}

	var listed []knownClone
	tried := map[string]bool{}
	for _, record := range missions.ReadRecords(g.Records) {
		if tried[record.Cwd] {
			continue
		}
		tried[record.Cwd] = true

		if seen, ok := g.ownersCloneAt(ctx, record.Cwd); ok && !holdsClone(listed, seen.Clone) {
			listed = append(listed, seen)
		}
	}
	if err := ctx.Err(); err != nil {
		return err
	}

	for _, earlier := range known {
		if !holdsClone(listed, earlier.Clone) {
			listed = append(listed, earlier)
		}
	}
	listed = listed[:min(len(listed), knownClonesLimit)]
	if !corrupt && slices.Equal(listed, known) {
		return nil
	}
	return g.writeKnownClones(listed)
}

func holdsClone(clones []knownClone, path string) bool {
	return slices.ContainsFunc(clones, func(held knownClone) bool { return held.Clone == path })
}

// ownersCloneAt answers the clone a session in cwd shows the bench, unless the
// session or the clone is inside Root.
func (g *GitWorkspaces) ownersCloneAt(ctx context.Context, cwd string) (knownClone, bool) {
	ctx, cancel := context.WithTimeout(ctx, cloneCheckLimit)
	defer cancel()

	clone, repository, ok := g.cloneAt(ctx, cwd)
	if !ok || g.underRoot(cwd) || g.underRoot(clone) {
		return knownClone{}, false
	}
	return knownClone{Clone: clone, Repository: repository}, true
}

// cloneAt answers the clone that dir belongs to and the GitHub repository its
// origin names. A linked worktree belongs to the repository it was added to:
// the parent of the shared git directory, or that directory itself for a bare
// repository. A boxed task's folder, and anything in one, is no clone: no git
// runs there.
func (g *GitWorkspaces) cloneAt(ctx context.Context, dir string) (clone, repository string, ok bool) {
	if g.inBoxedFolder(dir) {
		return "", "", false
	}
	common, err := g.git(ctx, dir, "rev-parse", "--path-format=absolute", "--git-common-dir")
	if err != nil {
		return "", "", false
	}
	clone = filepath.Clean(common)
	if filepath.Base(clone) == ".git" {
		clone = filepath.Dir(clone)
	}
	if g.inBoxedFolder(clone) {
		return "", "", false
	}
	remote, err := g.git(ctx, clone, "remote", "get-url", remoteName)
	if err != nil {
		return "", "", false
	}
	repository, ok = GitHubRepository(remote)
	return clone, repository, ok
}

// rememberedClone answers the most recently seen clone of repository that still
// is one. A list that cannot be read holds none.
func (g *GitWorkspaces) rememberedClone(ctx context.Context, repository string) (string, bool) {
	known, _, err := g.knownClones()
	if err != nil {
		return "", false
	}
	for _, held := range known {
		if strings.EqualFold(held.Repository, repository) && g.stillCloneOf(ctx, held.Clone, repository) {
			return held.Clone, true
		}
	}
	return "", false
}

// stillCloneOf says whether the folder at path is still a clone of its own,
// outside Root, whose origin names repository. A folder that now only lies
// inside another repository, links elsewhere or is a linked worktree belongs to
// a clone at some other path.
func (g *GitWorkspaces) stillCloneOf(ctx context.Context, path, repository string) bool {
	ctx, cancel := context.WithTimeout(ctx, cloneCheckLimit)
	defer cancel()

	clone, named, ok := g.cloneAt(ctx, path)
	return ok && clone == path && strings.EqualFold(named, repository) && !g.underRoot(path)
}

// underRoot says whether path is Root or inside it, either as spelled or with
// its links followed. Folders are compared by identity, so another case or a
// link to Root makes no difference. A path that cannot be followed counts as
// inside.
func (g *GitWorkspaces) underRoot(path string) bool {
	root, err := os.Stat(g.Root)
	if errors.Is(err, os.ErrNotExist) {
		return false
	}
	if err != nil {
		return true
	}
	followed, err := filepath.EvalSymlinks(path)
	if err != nil {
		return true
	}

	for _, spelled := range []string{filepath.Clean(path), followed} {
		for dir := spelled; ; dir = filepath.Dir(dir) {
			if info, err := os.Stat(dir); err == nil && os.SameFile(info, root) {
				return true
			}
			if filepath.Dir(dir) == dir {
				break
			}
		}
	}
	return false
}

func (g *GitWorkspaces) knownClonesPath() string {
	return filepath.Join(g.Root, knownClonesFileName)
}

// knownClones reads the list. A missing file and a corrupt one both hold none,
// and corrupt says it was the second. An entry without an absolute path is left
// out, as git would take it to mean the daemon's own working directory.
func (g *GitWorkspaces) knownClones() (clones []knownClone, corrupt bool, err error) {
	content, err := os.ReadFile(g.knownClonesPath())
	if errors.Is(err, os.ErrNotExist) {
		return nil, false, nil
	}
	if err != nil {
		return nil, false, fmt.Errorf("read the known clones: %w", err)
	}

	var stored knownClonesFile
	if json.Unmarshal(content, &stored) != nil {
		return nil, true, nil
	}
	clones = slices.DeleteFunc(stored.Clones, func(held knownClone) bool { return !filepath.IsAbs(held.Clone) })
	return clones, false, nil
}

func (g *GitWorkspaces) writeKnownClones(clones []knownClone) error {
	content, err := json.MarshalIndent(knownClonesFile{Clones: clones}, "", "  ")
	if err != nil {
		return fmt.Errorf("encode the known clones: %w", err)
	}
	if err := os.MkdirAll(g.Root, 0o700); err != nil {
		return fmt.Errorf("make the folder for the known clones: %w", err)
	}
	if err := atomicfile.Write(g.knownClonesPath(), append(content, '\n'), 0o600); err != nil {
		return fmt.Errorf("write the known clones: %w", err)
	}
	return nil
}

// keepSeeingClones has the Workspaces see the bench's clones at once and then
// every minute until ctx ends. It logs the first failure in a row.
func (s *Supervisor) keepSeeingClones(ctx context.Context) {
	failing := false
	for {
		err := s.Workspaces.SeeClones(ctx)
		if ctx.Err() != nil {
			return
		}
		if err != nil && !failing {
			s.say("could not remember the clones on this bench, will try again: %v", err)
		}
		failing = err != nil

		if !sleep(ctx, seeClonesEvery) {
			return
		}
	}
}
