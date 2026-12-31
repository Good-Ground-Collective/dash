package sandbox_test

import (
	"context"
	"errors"
	"path/filepath"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/toolchain"
)

// sandboxReason is the reason a sandbox check with folders gives for the bench.
func (b *folderBench) sandboxReason(t *testing.T, folders toolchain.BenchFolders) string {
	t.Helper()

	probed := toolchain.SandboxCheck{Engine: onlyDocker{b.engine}, Folders: folders, RunsTasks: true}.Probe(t.Context())
	if probed.Reason == nil {
		return ""
	}
	return *probed.Reason
}

// TestRecordedFoldersAnswerAsTheDaemonDoes compares a process that does not
// test with the daemon.
func TestRecordedFoldersAnswerAsTheDaemonDoes(t *testing.T) {
	cases := map[string]func(t *testing.T, b *folderBench){
		"during the first test": func(t *testing.T, b *folderBench) { _ = b.builder.CheckFolders(t.Context()) },
		"seen":                  func(t *testing.T, b *folderBench) { _ = b.check(t) },
		"unseen": func(t *testing.T, b *folderBench) {
			b.unshared = b.dirs[0]
			_ = b.check(t)
		},
		"another refusal": func(t *testing.T, b *folderBench) {
			b.engine.createErr = errors.New("no space left on device")
			_ = b.check(t)
		},
		"slow": func(t *testing.T, b *folderBench) {
			b.engine.createErr = context.DeadlineExceeded
			_ = b.check(t)
		},
		"gone": func(t *testing.T, b *folderBench) {
			b.engine.createErr = docker.ErrUnavailable
			_ = b.check(t)
		},
		"no image named": func(t *testing.T, b *folderBench) {
			b.builder.DevelopmentImage = ""
			_ = b.check(t)
		},
		"the image lost": func(t *testing.T, b *folderBench) {
			_ = b.check(t)
			b.loseImage()
			_ = b.check(t)
		},
		"the image not to be had": func(t *testing.T, b *folderBench) {
			b.loseImage()
			b.engine.pullErrs[developmentImage] = errors.New("no such tag")
			_ = b.builder.EnsureBase(t.Context())
			_ = b.check(t)
		},
	}
	for name, arrange := range cases {
		t.Run(name, func(t *testing.T) {
			b := newFolderBench(t)
			b.builder.VerdictPath = filepath.Join(t.TempDir(), "folders-check")
			arrange(t, b)
			status := sandbox.RecordedFolders{Builder: &sandbox.Builder{
				Engine: b.engine, Version: b.builder.Version, DevelopmentImage: b.builder.DevelopmentImage, VerdictPath: b.builder.VerdictPath,
			}}

			if got, want := b.sandboxReason(t, status), b.sandboxReason(t, b.builder); got != want {
				t.Errorf("the record gives %q, want %q as the daemon does", got, want)
			}
		})
	}
}

func TestRecordedFoldersOfNothingTheDaemonRecorded(t *testing.T) {
	cases := map[string]struct {
		arrange func(t *testing.T, b *folderBench)
		want    error
	}{
		"no record": {arrange: func(*testing.T, *folderBench) {}, want: toolchain.ErrFoldersUntested},
		"another engine": {
			arrange: func(t *testing.T, b *folderBench) {
				_ = b.check(t)
				b.engine.version = "30.0"
			},
			want: toolchain.ErrFoldersUntested,
		},
		"no image, which status looks for itself": {arrange: func(_ *testing.T, b *folderBench) { b.loseImage() }},
	}
	for name, test := range cases {
		t.Run(name, func(t *testing.T) {
			b := newFolderBench(t)
			b.builder.VerdictPath = filepath.Join(t.TempDir(), "folders-check")
			test.arrange(t, b)

			if err := (sandbox.RecordedFolders{Builder: b.builder}).CheckFolders(t.Context()); !errors.Is(err, test.want) {
				t.Errorf("CheckFolders() = %v, want %v", err, test.want)
			}
		})
	}
}

// onlyDocker is the folder bench's engine as Docker's own, answering a ping.
type onlyDocker struct{ *upgradableEngine }

func (onlyDocker) Ping(context.Context) error { return nil }

func (e onlyDocker) Version(ctx context.Context) (docker.Version, error) {
	version, err := e.upgradableEngine.Version(ctx)
	version.APIVersion, version.MinAPIVersion, version.Components = "1.44", "1.24", []string{"Engine"}
	return version, err
}
