// Package toolchain checks that the bench has what a task needs, which is
// Node, the claude CLI and git, and records where it found them. A service
// starts with a short PATH that lacks the Node that nvm, fnm or volta install
// for the owner's shell, so the check runs once from the installing shell and
// records absolute paths; later checks only confirm those paths still work.
package toolchain

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"
)

const versionTimeout = 10 * time.Second

// Tool is one program the toolchain needs: where it is and the version it
// printed.
type Tool struct {
	Path    string `json:"path"`
	Version string `json:"version"`
}

// Record is what an install found, kept in toolchain.json. Tasks false means
// the owner chose a bench that only sends heartbeats, and the tools are empty.
type Record struct {
	Tasks     bool      `json:"tasks"`
	Node      Tool      `json:"node,omitzero"`
	Claude    Tool      `json:"claude,omitzero"`
	Git       Tool      `json:"git,omitzero"`
	CheckedAt time.Time `json:"checkedAt,omitzero"`
}

// Dirs are the directories of the recorded node, claude and git, in that order
// and without repeats. A program run for the bench, such as an npm-installed
// claude whose first line is `#!/usr/bin/env node`, needs them first on its
// PATH, because the service's own PATH lacks nvm, fnm and volta.
func (r Record) Dirs() []string {
	var dirs []string
	for _, path := range []string{r.Node.Path, r.Claude.Path, r.Git.Path} {
		if path == "" {
			continue
		}
		dir := filepath.Dir(path)
		if !slices.Contains(dirs, dir) {
			dirs = append(dirs, dir)
		}
	}
	return dirs
}

// Status is whether the bench can run tasks right now. Reason is a sentence
// for the owner when it cannot. Record holds the tools as the check found
// them, with the versions they print now.
type Status struct {
	Ready  bool
	Reason string
	Record Record
}

// Problem is one tool that is missing or too old, with a sentence that says how
// to fix it.
type Problem struct {
	Message string
}

// Runner finds programs and runs them. harness.ExecRunner is one.
type Runner interface {
	// Locate answers the absolute path of the program, or an error when it is
	// on none of the directories searched.
	Locate(program string) (string, error)

	// Run runs the program, which may be an absolute path, and answers what it
	// printed.
	Run(ctx context.Context, program string, args ...string) (string, error)
}

type minimum struct {
	major, minor int
}

type requirement struct {
	name    string
	program string
	fix     string
	least   minimum
	tool    func(*Record) *Tool
}

func requirements() []requirement {
	return []requirement{
		{name: "Node", program: "node", fix: "install Node 20 or later", least: minimum{major: 20}, tool: func(r *Record) *Tool { return &r.Node }},
		{name: "Claude", program: "claude", fix: "install the claude CLI (Claude Code)", tool: func(r *Record) *Tool { return &r.Claude }},
		gitRequirement(),
	}
}

// gitRequirement is the git a task needs. 2.31 is the first that takes the
// settings which keep a run from the bench's credential helpers.
func gitRequirement() requirement {
	return requirement{name: "Git", program: "git", fix: "install git 2.31 or later", least: minimum{major: 2, minor: 31}, tool: func(r *Record) *Tool { return &r.Git }}
}

// CheckGit reads the version out of what `git --version` printed, and says
// whether that git is older than a task needs.
func CheckGit(printed string) (version string, tooOld bool, err error) {
	version, err = ParseVersion(printed)
	if err != nil {
		return "", false, err
	}
	return version, gitRequirement().tooOld(version), nil
}

// GitFix is what the owner of a paired bench without a good enough git has to
// do. Installing again records the new git, whose folder may not be the one the
// old git was recorded in.
func GitFix() string { return gitRequirement().fix + ", then run bench-daemon install" }

var versionPattern = regexp.MustCompile(`(\d+)\.(\d+)(?:\.(\d+))?`)

// ParseVersion reads the first dotted version number out of what a tool
// printed, such as `v24.15.0`, `git version 2.50.1 (Apple Git-155)` or `2.1.0
// (Claude Code)`, and answers it without the leading v.
func ParseVersion(printed string) (string, error) {
	found := versionPattern.FindString(printed)
	if found == "" {
		return "", fmt.Errorf("no version in %q", strings.TrimSpace(printed))
	}
	return found, nil
}

// outlivingPath follows path through its symlinks when it runs through one of
// fnm's per-shell directories, which fnm removes when the shell ends, to the
// version directory fnm keeps. Any other path is kept as found, so Homebrew's
// bin/node is not pinned to a Cellar path that changes on every upgrade.
func outlivingPath(path string) string {
	if !slices.Contains(strings.Split(path, string(filepath.Separator)), "fnm_multishells") {
		return path
	}
	resolved, err := filepath.EvalSymlinks(path)
	if err != nil {
		return path
	}
	return resolved
}

func (m minimum) allows(version string) bool {
	parts := versionPattern.FindStringSubmatch(version)
	if parts == nil {
		return false
	}
	major, _ := strconv.Atoi(parts[1])
	minor, _ := strconv.Atoi(parts[2])
	if major != m.major {
		return major > m.major
	}
	return minor >= m.minor
}

func (r requirement) readVersion(ctx context.Context, runner Runner, path string) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, versionTimeout)
	defer cancel()

	printed, err := runner.Run(ctx, path, "--version")
	if err != nil {
		return "", err
	}
	return ParseVersion(printed)
}

func (r requirement) tooOld(version string) bool {
	return r.least != (minimum{}) && !r.least.allows(version)
}

// Resolve finds node, claude and git with runner, as the installing shell sees
// them, reads their versions and answers the Record to keep. A tool that is
// missing, will not print a version or is too old is a Problem, and its slot in
// the Record is left empty.
func Resolve(ctx context.Context, runner Runner, now time.Time) (Record, []Problem) {
	record := Record{Tasks: true, CheckedAt: now}
	var problems []Problem
	for _, need := range requirements() {
		found, err := runner.Locate(need.program)
		if err != nil {
			problems = append(problems, Problem{Message: fmt.Sprintf("%s is missing: %s, or run install with --no-tasks", need.name, need.fix)})
			continue
		}
		path := outlivingPath(found)
		version, err := need.readVersion(ctx, runner, path)
		if err != nil {
			problems = append(problems, Problem{Message: fmt.Sprintf("%s at %s printed no version (%v): %s, or run install with --no-tasks", need.name, path, err, need.fix)})
			continue
		}
		if need.tooOld(version) {
			problems = append(problems, Problem{Message: fmt.Sprintf("%s %s is too old: %s, or run install with --no-tasks", need.name, version, need.fix)})
			continue
		}
		*need.tool(&record) = Tool{Path: path, Version: version}
	}
	return record, problems
}

// Recheck confirms that every tool in record is still where it was and still
// runs at a version that is good enough, and says why not when one is not. It
// expects runner to put record.Dirs() first on the PATH of what it runs. A
// record made with --no-tasks is never ready.
func Recheck(ctx context.Context, runner Runner, record Record) Status {
	if !record.Tasks {
		return Status{Reason: "Tasks are turned off on this bench (installed with --no-tasks)", Record: record}
	}

	current := record
	var reasons []string
	for _, need := range requirements() {
		tool := need.tool(&current)
		reason := need.recheck(ctx, runner, tool)
		if reason != "" {
			reasons = append(reasons, reason)
		}
	}
	if len(reasons) > 0 {
		return Status{Reason: strings.Join(reasons, "; "), Record: current}
	}
	return Status{Ready: true, Record: current}
}

func (r requirement) recheck(ctx context.Context, runner Runner, tool *Tool) string {
	if tool.Path == "" {
		return r.name + " was not recorded"
	}
	if _, err := os.Stat(tool.Path); errors.Is(err, os.ErrNotExist) {
		return fmt.Sprintf("%s is missing: %s is gone", r.name, tool.Path)
	}
	version, err := r.readVersion(ctx, runner, tool.Path)
	if err != nil {
		return fmt.Sprintf("%s at %s does not run: %v", r.name, tool.Path, err)
	}
	tool.Version = version
	if r.tooOld(version) {
		return fmt.Sprintf("%s %s is too old: %s", r.name, version, r.fix)
	}
	return ""
}
