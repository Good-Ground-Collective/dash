package sandbox_test

import (
	"archive/tar"
	"errors"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

func builtContext(t *testing.T, dir string) fakeBuild {
	t.Helper()

	h := newHarness()
	if _, err := h.builder.Build(t.Context(), request(dir)); err != nil {
		t.Fatalf("Build() failed: %v", err)
	}
	return h.engine.built()[0]
}

func TestTheContextIsTheCloneWithoutGitOrLinksThatLeaveIt(t *testing.T) {
	outside := repository(t, map[string]string{"key": secret})
	dir := dockerfileRepository(t, fromBase)
	write(t, dir, ".git/config", "[core]")
	write(t, dir, "vendor/.git", "gitdir: elsewhere")
	write(t, dir, "deep/.GIT/config", "[core]")
	write(t, dir, "bin/run", "#!/bin/sh\n")
	if err := os.Chmod(filepath.Join(dir, "bin/run"), 0o755); err != nil {
		t.Fatal(err)
	}
	symlink(t, "run", dir, "bin/again")
	symlink(t, "../bin", dir, "deep/bin")
	symlink(t, filepath.Join(outside, "key"), dir, "absolute")
	symlink(t, "../key", dir, "relative")
	symlink(t, "../../key", dir, "deep/relative")
	pipe(t, dir, "pipe")

	build := builtContext(t, dir)

	want := []string{".dash/", ".dash/stack.yaml", "Dockerfile", "bin/", "bin/again", "bin/run", "deep/", "deep/bin", "vendor/"}
	if diff := cmp.Diff(want, slices.Sorted(maps.Keys(build.files))); diff != "" {
		t.Errorf("context (-want +got):\n%s", diff)
	}
	run, again := build.headers["bin/run"], build.headers["bin/again"]
	if run.Mode != 0o755 || run.Uid != 0 || run.Gid != 0 {
		t.Errorf("bin/run = mode %o of %d:%d, want 755 of 0:0", run.Mode, run.Uid, run.Gid)
	}
	if again.Typeflag != tar.TypeSymlink || again.Linkname != "run" {
		t.Errorf("bin/again = %c to %q, want a link to run", again.Typeflag, again.Linkname)
	}
}

func TestTheContextHonoursIgnoreFiles(t *testing.T) {
	files := map[string]string{
		standards.StackFilePath: "dockerfile: docker/Dockerfile\n",
		"docker/Dockerfile":     fromBase,
		"keep":                  "",
		"secret.env":            "",
		"logs/a":                "",
		"logs/keep":             "",
	}
	cases := []struct {
		name   string
		ignore map[string]string
		want   []string
	}{
		{"the clone's", map[string]string{".dockerignore": "docker\n*.env\nlogs\n!logs/keep\n.dash\n"},
			[]string{".dockerignore", "docker/Dockerfile", "keep", "logs/keep"}},
		{"the Dockerfile's wins", map[string]string{".dockerignore": "keep\n", "docker/Dockerfile.dockerignore": "logs\n.dash\ndocker\n.dockerignore\n"},
			[]string{"docker/Dockerfile", "keep", "secret.env"}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			dir := repository(t, files)
			for name, content := range tc.ignore {
				write(t, dir, name, content)
			}

			build := builtContext(t, dir)

			got := slices.DeleteFunc(slices.Sorted(maps.Keys(build.files)), func(name string) bool { return strings.HasSuffix(name, "/") })
			if diff := cmp.Diff(tc.want, got); diff != "" {
				t.Errorf("context (-want +got):\n%s", diff)
			}
		})
	}
}

func TestFilesOfAHostileCloneAreRefused(t *testing.T) {
	outside := repository(t, map[string]string{"Dockerfile": fromBase, "ignore": "x\n"})
	cases := []struct {
		name, dockerfile string
		setup            func(t *testing.T, dir string)
	}{
		{"no Dockerfile", "Dockerfile", func(*testing.T, string) {}},
		{"a linked Dockerfile", "Dockerfile", func(t *testing.T, dir string) { symlink(t, filepath.Join(outside, "Dockerfile"), dir, "Dockerfile") }},
		{"a Dockerfile that is a pipe", "Dockerfile", func(t *testing.T, dir string) { pipe(t, dir, "Dockerfile") }},
		{"a Dockerfile in .git", ".git/Dockerfile", func(t *testing.T, dir string) { write(t, dir, ".git/Dockerfile", fromBase) }},
		{"a Dockerfile in .GIT", ".GIT/Dockerfile", func(t *testing.T, dir string) { write(t, dir, ".git/Dockerfile", fromBase) }},
		{"a Dockerfile that is too large", "Dockerfile", func(t *testing.T, dir string) {
			write(t, dir, "Dockerfile", fromBase+"#"+strings.Repeat("a", 1<<20))
		}},
		{"a linked ignore file", "Dockerfile", func(t *testing.T, dir string) {
			write(t, dir, "Dockerfile", fromBase)
			symlink(t, filepath.Join(outside, "ignore"), dir, ".dockerignore")
		}},
		{"a context that is too large", "Dockerfile", func(t *testing.T, dir string) {
			write(t, dir, "Dockerfile", fromBase)
			write(t, dir, "big", "")
			if err := os.Truncate(filepath.Join(dir, "big"), 512<<20+1); err != nil {
				t.Fatal(err)
			}
		}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			h := newHarness()
			dir := stackRepository(t, "dockerfile: "+tc.dockerfile+"\n")
			tc.setup(t, dir)

			_, err := h.builder.Build(t.Context(), request(dir))

			var failure *sandbox.Error
			if !errors.As(err, &failure) || (failure.Code != sandbox.CodeImageFailed && failure.Code != sandbox.CodeStackFileInvalid) {
				t.Errorf("Build() = %v, want a refusal", err)
			}
			if tc.dockerfile != "Dockerfile" && err != nil && strings.Contains(err.Error(), tc.dockerfile) {
				t.Errorf("error = %q, want no value of the stack file", err)
			}
			if len(h.engine.built()) != 0 {
				t.Errorf("built %v, want nothing", h.engine.built())
			}
			wantNothingLeft(t, h.engine)
		})
	}
}
