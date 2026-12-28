package tasks

import (
	"context"
	"strings"
	"time"
	"unicode"
)

const (
	maxAuthorRunes = 256
	// authorLimit is how long git may take to say who commits are by.
	authorLimit = 10 * time.Second
)

// GitAuthor is who the commits of a run are by, as git on this machine is set.
type GitAuthor struct {
	Name  string `json:"name,omitempty"`
	Email string `json:"email,omitempty"`
}

// Author answers who the commits of the task's run in a container are by: the
// user.name and user.email git has in the owner's clone, or under Root for a
// task with no repository, and for one that is not set what git makes of the
// bench's settings, account and machine. git is never run in the task's own
// folder. A value git has none for, as when user.useConfigOnly forbids making
// one up, is left empty. The other is still answered, though git here would
// refuse a commit without both.
func (g *GitWorkspaces) Author(ctx context.Context, taskID string) GitAuthor {
	dir := g.Root
	if entry, held, err := g.entry(taskID); err == nil && held && entry.Clone != "" {
		dir = entry.Clone
	}
	if g.inBoxedFolder(dir) {
		return GitAuthor{}
	}
	ctx, cancel := context.WithTimeout(ctx, authorLimit)
	defer cancel()

	author := GitAuthor{Name: g.configured(ctx, dir, "user.name"), Email: g.configured(ctx, dir, "user.email")}
	if author.Name != "" && author.Email != "" {
		return author
	}
	detected := g.detectedAuthor(ctx, dir)
	if author.Name == "" {
		author.Name = detected.Name
	}
	if author.Email == "" {
		author.Email = detected.Email
	}
	return author
}

func (g *GitWorkspaces) configured(ctx context.Context, dir, key string) string {
	value, err := g.git(ctx, dir, "config", "-z", "--get", key)
	if err != nil {
		return ""
	}
	return authorValue(value)
}

// detectedAuthor answers the author git would give a commit made in dir now, or
// nobody when git would refuse the commit for want of one.
func (g *GitWorkspaces) detectedAuthor(ctx context.Context, dir string) GitAuthor {
	ident, err := g.git(ctx, dir, "var", "GIT_AUTHOR_IDENT")
	if err != nil {
		return GitAuthor{}
	}
	name, rest, _ := strings.Cut(ident, " <")
	email, _, closed := strings.Cut(rest, ">")
	if !closed {
		return GitAuthor{}
	}
	return GitAuthor{Name: authorValue(name), Email: authorValue(email)}
}

// authorValue is a value of git's without control characters and cut to a
// length.
func authorValue(value string) string {
	runes := []rune(strings.Map(func(r rune) rune {
		if unicode.IsControl(r) {
			return -1
		}
		return r
	}, value))
	return string(runes[:min(len(runes), maxAuthorRunes)])
}
