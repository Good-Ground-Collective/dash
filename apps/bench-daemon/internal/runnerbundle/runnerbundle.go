// Package runnerbundle gives the task supervisor the runner program. A release
// build carries the runner inside the daemon binary, so it is signed, checked
// and updated with the daemon and can never be out of step with the protocol
// the daemon speaks. A build without the runnerbundle tag, such as a local
// build or a test, runs the file named by the development override instead.
package runnerbundle

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"path/filepath"
)

// ErrTasksOff means this daemon has no runner to start tasks with: its build
// carries no bundle and no development runner was named. The error text says
// why, for the owner to read.
var ErrTasksOff = errors.New("tasks are off: this daemon build has no embedded runner and BENCH_DAEMON_RUNNER names none")

var (
	errNoToolchain = errors.New("runner source needs the toolchain store that records the node")
	errNoStateDir  = errors.New("runner source needs the daemon state folder")
)

// ErrRunnerChanged means the unpacked runner differs from the bundle even after
// it was written again, so it is not safe to start a task with it.
var ErrRunnerChanged = errors.New("the unpacked runner does not match the embedded runner")

// runnerFileName is the unpacked runner's name inside its hash folder.
const runnerFileName = "runner.mjs"

// hashFolderLength is how many hex digits of the bundle's sha256 name its folder.
const hashFolderLength = 16

// Options say where the runner lives and how to find Node.
type Options struct {
	// StateDir is the daemon's state folder, which holds the unpacked runner
	// in runner/<hash>/runner.mjs.
	StateDir string

	// Node finds the Node that runs the runner.
	Node RecordedNode

	// DevRunner is the value of BENCH_DAEMON_RUNNER, a runner file to run in
	// place. A build with an embedded runner ignores it.
	DevRunner string
}

// Source answers the runner command for the task supervisor.
type Source struct {
	node    RecordedNode
	bundle  []byte
	sum     [sha256.Size]byte
	script  string
	inPlace bool
	// stateDir is where a development runner is copied to for a container.
	stateDir string
}

// unpackedDir is the folder in the daemon's state folder that holds the unpacked
// runner.
func unpackedDir(stateDir string) string { return filepath.Join(stateDir, "runner") }

// New picks the runner: the embedded bundle when the build has one, else the
// file in Options.DevRunner. It unpacks the embedded bundle at once and removes
// the runners unpacked by other bundles, best effort: a folder that cannot be
// removed does not stop the daemon. It answers ErrTasksOff when the build has
// neither.
func New(options Options) (*Source, error) {
	return newSource(embeddedRunner(), options)
}

// Command answers the Node and the runner script to start a task with. It
// checks the unpacked runner against the embedded bundle first, writes it again
// when it is missing or changed, and answers ErrRunnerChanged when it still
// differs.
func (s *Source) Command(ctx context.Context) (string, string, error) {
	node, err := s.node.NodePath(ctx)
	if err != nil {
		return "", "", err
	}
	if s.inPlace {
		if _, err := os.Stat(s.script); err != nil {
			return "", "", fmt.Errorf("find development runner: %w", err)
		}
		return node, s.script, nil
	}
	if err := s.ensureUnpacked(); err != nil {
		return "", "", err
	}
	return node, s.script, nil
}

// Script answers the runner script of a task that runs in a container, which
// needs no Node of this machine. Its folder holds nothing but the script, so
// that the folder can be shown to a task: a development runner is copied into
// one of its own.
func (s *Source) Script(context.Context) (string, error) {
	if !s.inPlace {
		return s.script, s.ensureUnpacked()
	}
	content, err := os.ReadFile(s.script)
	if err != nil {
		return "", fmt.Errorf("read development runner: %w", err)
	}
	if s.stateDir == "" {
		return "", errNoStateDir
	}
	sum := sha256.Sum256(content)
	copied := &Source{
		bundle: content,
		sum:    sum,
		script: filepath.Join(unpackedDir(s.stateDir), hex.EncodeToString(sum[:])[:hashFolderLength], runnerFileName),
	}
	return copied.script, copied.ensureUnpacked()
}

func newSource(bundle []byte, options Options) (*Source, error) {
	if options.Node.Store.Path == "" {
		return nil, errNoToolchain
	}
	if len(bundle) == 0 && options.DevRunner == "" {
		return nil, ErrTasksOff
	}
	if len(bundle) == 0 {
		script, err := filepath.Abs(options.DevRunner)
		if err != nil {
			return nil, fmt.Errorf("resolve development runner %s: %w", options.DevRunner, err)
		}
		return &Source{node: options.Node, script: script, stateDir: options.StateDir, inPlace: true}, nil
	}
	if options.StateDir == "" {
		return nil, errNoStateDir
	}

	sum := sha256.Sum256(bundle)
	folder := hex.EncodeToString(sum[:])[:hashFolderLength]
	s := &Source{
		node:   options.Node,
		bundle: bundle,
		sum:    sum,
		script: filepath.Join(unpackedDir(options.StateDir), folder, runnerFileName),
	}
	if err := s.ensureUnpacked(); err != nil {
		return nil, err
	}
	_ = removeOtherRunners(unpackedDir(options.StateDir), folder)
	return s, nil
}
