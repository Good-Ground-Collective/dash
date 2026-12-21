package runnerbundle

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"os"
	"path/filepath"
	"testing"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/toolchain"
)

var _ tasks.RunnerSource = (*Source)(nil)

// recordedNode saves a toolchain record naming path as the bench's Node into a
// store of its own and answers the node that reads it.
func recordedNode(t *testing.T, path string) RecordedNode {
	t.Helper()
	store := toolchain.NewStore(t.TempDir())
	if err := store.Save(toolchain.Record{Tasks: true, Node: toolchain.Tool{Path: path, Version: "24.0.0"}}); err != nil {
		t.Fatalf("save toolchain record: %v", err)
	}
	return RecordedNode{Store: store}
}

var fixtureBundle = []byte("export const runner = 1;\n")

func unpackedPath(stateDir string, bundle []byte) string {
	sum := sha256.Sum256(bundle)
	return filepath.Join(stateDir, "runner", hex.EncodeToString(sum[:])[:16], "runner.mjs")
}

func newFixtureSource(t *testing.T) (*Source, string) {
	t.Helper()
	stateDir := t.TempDir()
	source, err := newSource(fixtureBundle, Options{StateDir: stateDir, Node: recordedNode(t, "/n/node")})
	if err != nil {
		t.Fatalf("newSource() failed: %v", err)
	}
	return source, stateDir
}

func readFile(t *testing.T, path string) []byte {
	t.Helper()
	content, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read %s: %v", path, err)
	}
	return content
}

func TestNewSourceUnpacksTheBundleUnderItsHashAtStart(t *testing.T) {
	_, stateDir := newFixtureSource(t)

	got := readFile(t, unpackedPath(stateDir, fixtureBundle))

	if diff := cmp.Diff(fixtureBundle, got); diff != "" {
		t.Errorf("unpacked runner (-want +got):\n%s", diff)
	}
}

func TestCommandAnswersTheNodeAndTheUnpackedScript(t *testing.T) {
	source, stateDir := newFixtureSource(t)

	node, script, err := source.Command(context.Background())

	if err != nil {
		t.Fatalf("Command() failed: %v", err)
	}
	if node != "/n/node" {
		t.Errorf("Command() node = %q, want %q", node, "/n/node")
	}
	if want := unpackedPath(stateDir, fixtureBundle); script != want {
		t.Errorf("Command() script = %q, want %q", script, want)
	}
}

func TestCommandWritesTheRunnerAgainWhenItChangedOrWentMissing(t *testing.T) {
	tests := []struct {
		name   string
		damage func(path string) error
	}{
		{"changed", func(path string) error { return os.WriteFile(path, []byte("tampered"), 0o600) }},
		{"missing", os.Remove},
		{"emptied", func(path string) error { return os.WriteFile(path, nil, 0o600) }},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			source, stateDir := newFixtureSource(t)
			path := unpackedPath(stateDir, fixtureBundle)
			if err := tt.damage(path); err != nil {
				t.Fatal(err)
			}

			_, script, err := source.Command(context.Background())

			if err != nil {
				t.Fatalf("Command() failed: %v", err)
			}
			if diff := cmp.Diff(fixtureBundle, readFile(t, script)); diff != "" {
				t.Errorf("runner after Command() (-want +got):\n%s", diff)
			}
		})
	}
}

// TestCommandFailsWhenTheRunnerStillDiffersAfterWritingAgain corrupts the
// embedded copy so it no longer hashes to the sum it was unpacked under;
// whatever is written then differs from the bundle.
func TestCommandFailsWhenTheRunnerStillDiffersAfterWritingAgain(t *testing.T) {
	source, stateDir := newFixtureSource(t)
	source.bundle = []byte("corrupted")
	if err := os.WriteFile(unpackedPath(stateDir, fixtureBundle), []byte("tampered"), 0o600); err != nil {
		t.Fatal(err)
	}

	_, _, err := source.Command(context.Background())

	if !errors.Is(err, ErrRunnerChanged) {
		t.Errorf("Command() error = %v, want %v", err, ErrRunnerChanged)
	}
}

func TestCommandFailsWhenTheRunnerCannotBeWritten(t *testing.T) {
	source, stateDir := newFixtureSource(t)
	path := unpackedPath(stateDir, fixtureBundle)
	if err := os.Remove(path); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(path, "blocker"), 0o755); err != nil {
		t.Fatal(err)
	}

	_, _, err := source.Command(context.Background())

	var linkErr *os.LinkError
	if !errors.As(err, &linkErr) {
		t.Errorf("Command() error = %v, want it to wrap the *os.LinkError of the failed rename", err)
	}
	if errors.Is(err, ErrRunnerChanged) {
		t.Errorf("Command() error = %v, want the unpack failure, not %v", err, ErrRunnerChanged)
	}
}

func TestCommandAnswersTheNodeLookupFailure(t *testing.T) {
	source, _ := newFixtureSource(t)
	source.node = RecordedNode{Store: toolchain.NewStore(t.TempDir())}

	_, _, err := source.Command(context.Background())

	if !errors.Is(err, toolchain.ErrNotRecorded) {
		t.Errorf("Command() error = %v, want %v", err, toolchain.ErrNotRecorded)
	}
}

func TestNewSourceRunsTheDevelopmentRunnerInPlace(t *testing.T) {
	script := filepath.Join(t.TempDir(), "main.mjs")
	if err := os.WriteFile(script, []byte("console.log(1)"), 0o600); err != nil {
		t.Fatal(err)
	}
	source, err := newSource(nil, Options{DevRunner: script, Node: recordedNode(t, "/n/node")})
	if err != nil {
		t.Fatalf("newSource() failed: %v", err)
	}

	node, got, err := source.Command(context.Background())

	if err != nil {
		t.Fatalf("Command() failed: %v", err)
	}
	if node != "/n/node" || got != script {
		t.Errorf("Command() = (%q, %q), want (%q, %q)", node, got, "/n/node", script)
	}
}

func TestDevelopmentRunnerThatIsGoneFailsTheCommand(t *testing.T) {
	script := filepath.Join(t.TempDir(), "gone.mjs")
	source, err := newSource(nil, Options{DevRunner: script, Node: recordedNode(t, "/n/node")})
	if err != nil {
		t.Fatalf("newSource() failed: %v", err)
	}

	_, _, err = source.Command(context.Background())

	if !errors.Is(err, os.ErrNotExist) {
		t.Errorf("Command() error = %v, want %v", err, os.ErrNotExist)
	}
}

func TestEmbeddedRunnerBeatsTheDevelopmentRunner(t *testing.T) {
	stateDir := t.TempDir()
	source, err := newSource(fixtureBundle, Options{StateDir: stateDir, DevRunner: "/dev/main.mjs", Node: recordedNode(t, "/n/node")})
	if err != nil {
		t.Fatalf("newSource() failed: %v", err)
	}

	_, script, err := source.Command(context.Background())

	if err != nil {
		t.Fatalf("Command() failed: %v", err)
	}
	if want := unpackedPath(stateDir, fixtureBundle); script != want {
		t.Errorf("Command() script = %q, want %q", script, want)
	}
}

func TestNewSourceWithNoRunnerAtAllSaysTasksAreOff(t *testing.T) {
	_, err := newSource(nil, Options{StateDir: t.TempDir(), Node: recordedNode(t, "/n/node")})

	if !errors.Is(err, ErrTasksOff) {
		t.Errorf("newSource() error = %v, want %v", err, ErrTasksOff)
	}
}

func TestNewSourceNeedsAToolchainStoreAndAStateFolder(t *testing.T) {
	tests := []struct {
		name    string
		options Options
		want    error
	}{
		{"no toolchain store", Options{StateDir: "/state"}, errNoToolchain},
		{"no state folder", Options{Node: recordedNode(t, "/n/node")}, errNoStateDir},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			_, err := newSource(fixtureBundle, tt.options)

			if !errors.Is(err, tt.want) {
				t.Errorf("newSource() error = %v, want %v", err, tt.want)
			}
			if errors.Is(err, ErrTasksOff) {
				t.Errorf("newSource() error = %v, want it apart from %v", err, ErrTasksOff)
			}
		})
	}
}

func TestNewSourceRemovesRunnersOfEarlierBundles(t *testing.T) {
	stateDir := t.TempDir()
	oldFolder := filepath.Join(stateDir, "runner", "0123456789abcdef")
	if err := os.MkdirAll(oldFolder, 0o700); err != nil {
		t.Fatalf("make old runner folder: %v", err)
	}
	if err := os.WriteFile(filepath.Join(oldFolder, "runner.mjs"), []byte("old"), 0o600); err != nil {
		t.Fatalf("write old runner: %v", err)
	}
	source, err := newSource(fixtureBundle, Options{StateDir: stateDir, Node: recordedNode(t, "/n/node")})
	if err != nil {
		t.Fatalf("newSource() failed: %v", err)
	}

	_, script, err := source.Command(context.Background())

	if err != nil {
		t.Fatalf("Command() failed: %v", err)
	}
	want := unpackedPath(stateDir, fixtureBundle)
	if script != want {
		t.Errorf("Command() script = %q, want %q", script, want)
	}
	entries, err := os.ReadDir(filepath.Join(stateDir, "runner"))
	if err != nil {
		t.Fatalf("read runner folder: %v", err)
	}
	var got []string
	for _, entry := range entries {
		got = append(got, entry.Name())
	}
	if diff := cmp.Diff([]string{filepath.Base(filepath.Dir(want))}, got); diff != "" {
		t.Errorf("runner folders (-want +got):\n%s", diff)
	}
}

func TestNewSourceWorksWhenAnOldRunnerFolderCannotBeRemoved(t *testing.T) {
	if os.Geteuid() == 0 {
		t.Skip("root can remove folders whatever their permissions")
	}
	stateDir := t.TempDir()
	oldFolder := filepath.Join(stateDir, "runner", "0123456789abcdef")
	if err := os.MkdirAll(oldFolder, 0o700); err != nil {
		t.Fatalf("make old runner folder: %v", err)
	}
	if err := os.WriteFile(filepath.Join(oldFolder, "runner.mjs"), []byte("old"), 0o600); err != nil {
		t.Fatalf("write old runner: %v", err)
	}
	if err := os.Chmod(oldFolder, 0o500); err != nil {
		t.Fatalf("lock old runner folder: %v", err)
	}
	t.Cleanup(func() { _ = os.Chmod(oldFolder, 0o700) })

	source, err := newSource(fixtureBundle, Options{StateDir: stateDir, Node: recordedNode(t, "/n/node")})
	if err != nil {
		t.Fatalf("newSource() failed: %v", err)
	}

	_, script, err := source.Command(context.Background())

	if err != nil {
		t.Fatalf("Command() failed: %v", err)
	}
	if want := unpackedPath(stateDir, fixtureBundle); script != want {
		t.Errorf("Command() script = %q, want %q", script, want)
	}
	if _, err := os.Stat(filepath.Join(oldFolder, "runner.mjs")); err != nil {
		t.Errorf("old runner after a failed cleanup: %v, want it left in place", err)
	}
}
