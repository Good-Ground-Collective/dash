package sandbox_test

import (
	"context"
	"errors"
	"fmt"
	"os"
	"slices"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/toolchain"
)

func TestCheckFoldersPassesWhenEveryFolderIsSeen(t *testing.T) {
	b := newFolderBench(t)

	if err := b.check(t); err != nil {
		t.Fatalf("CheckFolders() = %v, want nil", err)
	}

	if b.started() != 1 {
		t.Errorf("started %d containers, want 1", b.started())
	}
	b.wantClean(t)
}

func TestCheckFoldersFailsWhenOneSharedFolderCannotBeUsed(t *testing.T) {
	for i, name := range sharedNames {
		cases := map[string]func(b *folderBench){
			"not shared": func(b *folderBench) { b.unshared = b.dirs[i] },
		}
		if i < 2 {
			cases["shared read-only"] = func(b *folderBench) { b.readOnly = b.dirs[i] }
		}
		for how, arrange := range cases {
			t.Run(name+" "+how, func(t *testing.T) {
				b := newFolderBench(t)
				arrange(b)

				if err := b.check(t); !errors.Is(err, docker.ErrMount) {
					t.Errorf("CheckFolders() = %v, want ErrMount", err)
				}

				b.wantClean(t)
			})
		}
	}
}

func TestCheckFoldersPassesWhenAFolderTasksOnlyReadIsSharedReadOnly(t *testing.T) {
	for _, i := range []int{2, 3, 4} {
		t.Run(sharedNames[i], func(t *testing.T) {
			b := newFolderBench(t)
			b.readOnly = b.dirs[i]

			if err := b.check(t); err != nil {
				t.Errorf("CheckFolders() = %v, want nil", err)
			}
		})
	}
}

func TestCheckFoldersMountsNewFoldersEachTime(t *testing.T) {
	b := newFolderBench(t)
	var mounted []string
	b.during = func(mounts []docker.Mount) {
		for _, mount := range mounts {
			mounted = append(mounted, mount.Source)
		}
	}

	for range 2 {
		b.builder.ForgetFolders()
		if err := b.check(t); err != nil {
			t.Fatalf("CheckFolders() = %v, want nil", err)
		}
	}

	slices.Sort(mounted)
	if len(slices.Compact(mounted)) != 2*len(sharedNames) {
		t.Errorf("mounted %v, want new folders each time", mounted)
	}
}

func TestCheckFoldersTellsARefusedMountFromOtherFailures(t *testing.T) {
	cases := map[string]struct {
		err   error
		mount bool
	}{
		"a refused mount": {err: fmt.Errorf("refused: %w", docker.ErrMount), mount: true},
		"another refusal": {err: errors.New("no space left on device")},
		"a slow engine":   {err: context.DeadlineExceeded},
	}
	for name, test := range cases {
		t.Run(name, func(t *testing.T) {
			b := newFolderBench(t)
			b.engine.createErr = test.err

			err := b.check(t)

			if !errors.Is(err, test.err) || errors.Is(err, docker.ErrMount) != test.mount {
				t.Errorf("CheckFolders() = %v, want %v", err, test.err)
			}
			b.wantClean(t)
		})
	}
}

func TestCheckFoldersSaysNothingOfATestItCouldNotJudge(t *testing.T) {
	cases := map[string]func(b *folderBench){
		"a test folder removed under it": func(b *folderBench) {
			b.during = func(mounts []docker.Mount) { _ = os.RemoveAll(mounts[0].Source) }
		},
		"a container killed": func(b *folderBench) {
			b.unshared, b.engine.exitCode = b.dirs[0], 137
		},
		"a container removed": func(b *folderBench) {
			b.engine.startErr = func(string) error { return docker.ErrNotFound }
		},
	}
	for name, arrange := range cases {
		t.Run(name, func(t *testing.T) {
			b := newFolderBench(t)
			arrange(b)

			if err := b.check(t); !errors.Is(err, toolchain.ErrFoldersUntested) {
				t.Errorf("CheckFolders() = %v, want ErrFoldersUntested", err)
			}

			tried := b.started()
			b.now = b.now.Add(9 * time.Second)
			_ = b.check(t)
			if b.started() != tried {
				t.Errorf("tried again after %s, want a wait", 9*time.Second)
			}
			b.now = b.now.Add(time.Second)
			_ = b.check(t)
			if b.started() != tried+1 {
				t.Errorf("started %d containers after the wait, want %d", b.started(), tried+1)
			}
			b.wantClean(t)
		})
	}
}
