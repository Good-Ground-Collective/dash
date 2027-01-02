package tasks

import (
	"crypto/rand"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"testing"
	"testing/iotest"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/mailbox"
)

// newStateDir is a temporary mailbox root whose state folder is made listable
// again when the test ends, so that it can be deleted.
func newStateDir(t *testing.T) string {
	t.Helper()

	stateDir := t.TempDir()
	t.Cleanup(func() { restoreOwnerAccess(filepath.Join(stateDir, taskStateFolder)) })
	return stateDir
}

func writtenRunFolder(t *testing.T, stateDir, taskID string) runFolder {
	t.Helper()

	file, err := newRunFolder(hostRunFolders(stateDir), taskID, rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	if err := file.WriteToken(tokenFileName, "first-fake-token"); err != nil {
		t.Fatal(err)
	}
	return file
}

func leaveCutWrite(t *testing.T, file runFolder) {
	t.Helper()

	left := filepath.Join(filepath.Dir(file.TokenPath()), ".github-token.123.tmp")
	if err := os.WriteFile(left, []byte("cut-fake-token"), 0o600); err != nil {
		t.Fatal(err)
	}
}

func wantMode(t *testing.T, path string, want fs.FileMode) {
	t.Helper()

	info, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	if got := info.Mode().Perm(); got != want {
		t.Errorf("mode of %s = %v, want %v", path, got, want)
	}
}

func wantGone(t *testing.T, path string) {
	t.Helper()

	if _, err := os.Lstat(path); !errors.Is(err, fs.ErrNotExist) {
		t.Errorf("stat of %s = %v, want it gone", path, err)
	}
}

func chmod(t *testing.T, path string, mode fs.FileMode) {
	t.Helper()

	if err := os.Chmod(path, mode); err != nil {
		t.Fatal(err)
	}
}

// keptFolder is a folder outside the state folder, holding one file, with modes
// that neither removal nor a write would set.
func keptFolder(t *testing.T) (dir, kept string) {
	t.Helper()

	dir = t.TempDir()
	kept = filepath.Join(dir, "keep")
	if err := os.WriteFile(kept, []byte("kept"), 0o600); err != nil {
		t.Fatal(err)
	}
	chmod(t, kept, 0o640)
	chmod(t, dir, 0o750)
	return dir, kept
}

func wantUntouched(t *testing.T, dir, kept string) {
	t.Helper()

	wantMode(t, dir, 0o750)
	wantMode(t, kept, 0o640)
	entries, err := os.ReadDir(dir)
	if err != nil || len(entries) != 1 {
		t.Errorf("the link's target holds %v, %v; want only the kept file", entries, err)
	}
	if raw, err := os.ReadFile(kept); err != nil || string(raw) != "kept" {
		t.Errorf("the kept file = %q, %v; want it unchanged", raw, err)
	}
}

// putLink replaces the folder at path with a link to target.
func putLink(t *testing.T, path, target string) {
	t.Helper()

	if err := os.Rename(path, filepath.Join(t.TempDir(), "moved")); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(target, path); err != nil {
		t.Fatal(err)
	}
}

func TestRunFolderRemoveDeletesALinkPutInPlaceOfTheRunFolder(t *testing.T) {
	file := writtenRunFolder(t, newStateDir(t), "task-1")
	target, kept := keptFolder(t)
	putLink(t, filepath.Dir(file.TokenPath()), target)

	if err := file.Remove(); err != nil {
		t.Fatalf("Remove() failed: %v", err)
	}

	wantGone(t, filepath.Dir(file.TokenPath()))
	wantUntouched(t, target, kept)
}

func TestRunFolderRemoveDeletesALinkLeftInTheRunFolder(t *testing.T) {
	file := writtenRunFolder(t, newStateDir(t), "task-1")
	target, kept := keptFolder(t)
	if err := os.Symlink(target, filepath.Join(filepath.Dir(file.TokenPath()), "link")); err != nil {
		t.Fatal(err)
	}

	if err := file.Remove(); err != nil {
		t.Fatalf("Remove() failed: %v", err)
	}

	wantGone(t, filepath.Dir(file.TokenPath()))
	wantUntouched(t, target, kept)
}

func TestRemoveRunFoldersDeletesLinksWithoutFollowingThem(t *testing.T) {
	cases := []struct {
		name     string
		replaced func(file runFolder) string
	}{
		{"in place of a run folder", func(file runFolder) string { return filepath.Dir(file.TokenPath()) }},
		{"in place of the state folder", func(file runFolder) string { return filepath.Dir(filepath.Dir(file.TokenPath())) }},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			stateDir := newStateDir(t)
			file := writtenRunFolder(t, stateDir, "task-1")
			state := filepath.Join(stateDir, taskStateFolder)
			chmod(t, state, 0o700)
			target, kept := keptFolder(t)
			putLink(t, tc.replaced(file), target)

			if err := removeRunFolders(hostRunFolders(stateDir)); err != nil {
				t.Fatalf("removeRunFolders() failed: %v", err)
			}

			wantGone(t, state)
			wantUntouched(t, target, kept)
		})
	}
}

func TestRunFolderWriteRefusesALinkInPlaceOfAFolder(t *testing.T) {
	cases := []struct {
		name     string
		replaced func(file runFolder) string
	}{
		{"in place of the run folder", func(file runFolder) string { return filepath.Dir(file.TokenPath()) }},
		{"in place of the state folder", func(file runFolder) string { return filepath.Dir(filepath.Dir(file.TokenPath())) }},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			stateDir := newStateDir(t)
			file := writtenRunFolder(t, stateDir, "task-1")
			chmod(t, filepath.Join(stateDir, taskStateFolder), 0o700)
			target, kept := keptFolder(t)
			putLink(t, tc.replaced(file), target)

			err := file.WriteToken(tokenFileName, "second-fake-token")

			if !errors.Is(err, errNotAFolder) {
				t.Errorf("Write() through a link = %v, want errNotAFolder", err)
			}
			wantUntouched(t, target, kept)
		})
	}
}

func TestBoxedRunFolderRefusesALinkInPlaceOfAFolder(t *testing.T) {
	cases := []struct {
		name     string
		replaced func(folder runFolder) string
	}{
		{"in place of the run folder", func(folder runFolder) string { return filepath.Dir(folder.TokenPath()) }},
		{"in place of the folder of token folders", func(folder runFolder) string { return filepath.Dir(filepath.Dir(folder.TokenPath())) }},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			folder, err := newRunFolder(boxedRunFolders(t.TempDir()), "task-1", rand.Reader)
			if err != nil {
				t.Fatal(err)
			}
			if err := folder.WriteToken(tokenFileName, "first-fake-token"); err != nil {
				t.Fatal(err)
			}
			target, kept := keptFolder(t)
			putLink(t, tc.replaced(folder), target)

			for _, write := range []func() error{folder.Make, func() error { return folder.WriteToken(tokenFileName, "second-fake-token") }} {
				err := write()

				if !errors.Is(err, errNotAFolder) || strings.Contains(err.Error(), filepath.Dir(folder.TokenPath())) {
					t.Errorf("writing through a link = %v, want errNotAFolder that does not name the run folder", err)
				}
			}
			wantUntouched(t, target, kept)
		})
	}
}

func TestRemoveRunFoldersDeletesALinkInPlaceOfTheFolderOfBoxedTokenFolders(t *testing.T) {
	stateDir := t.TempDir()
	target, kept := keptFolder(t)
	if err := os.Symlink(target, BoxedTokenFolders(stateDir)); err != nil {
		t.Fatal(err)
	}

	if err := removeRunFolders(boxedRunFolders(stateDir)); err != nil {
		t.Fatalf("removeRunFolders() failed: %v", err)
	}

	wantGone(t, BoxedTokenFolders(stateDir))
	wantUntouched(t, target, kept)
}

func TestRunFolderMakeMakesAnEmptyGHConfigFolder(t *testing.T) {
	folder, err := newRunFolder(hostRunFolders(newStateDir(t)), "task-1", rand.Reader)
	if err != nil {
		t.Fatal(err)
	}

	if err := folder.Make(); err != nil {
		t.Fatalf("Make() failed: %v", err)
	}

	wantMode(t, filepath.Dir(folder.GHConfigDir()), 0o700)
	wantMode(t, folder.GHConfigDir(), 0o700)
	if entries, err := os.ReadDir(folder.GHConfigDir()); err != nil || len(entries) != 0 {
		t.Errorf("ReadDir of the gh config folder = %v, %v; want it empty", entries, err)
	}
	wantGone(t, folder.TokenPath())
}

func TestRunFolderRemoveTokenKeepsTheFolder(t *testing.T) {
	folder := writtenRunFolder(t, newStateDir(t), "task-1")

	for range 2 {
		if err := folder.RemoveToken(tokenFileName); err != nil {
			t.Fatalf("RemoveToken() failed: %v", err)
		}
	}

	wantGone(t, folder.TokenPath())
	wantMode(t, filepath.Dir(folder.TokenPath()), 0o700)
}

func TestRunFolderHoldsOnlyTheTokenForItsOwnerAlone(t *testing.T) {
	file, err := newRunFolder(hostRunFolders(newStateDir(t)), "task-1", rand.Reader)
	if err != nil {
		t.Fatal(err)
	}

	for _, token := range []string{"first-fake-token", "second-fake-token"} {
		if err := file.WriteToken(tokenFileName, token); err != nil {
			t.Fatalf("Write(%q) failed: %v", token, err)
		}
		raw, err := os.ReadFile(file.TokenPath())
		if err != nil || string(raw) != token {
			t.Errorf("after Write(%q) the file = %q, %v; want %q, nil", token, raw, err, token)
		}
		info, err := os.Stat(file.TokenPath())
		if err != nil {
			t.Fatal(err)
		}
		if got := info.Mode().Perm(); got != 0o600 {
			t.Errorf("after Write(%q) mode = %v, want 0600", token, got)
		}
		entries, err := os.ReadDir(filepath.Dir(file.TokenPath()))
		if err != nil {
			t.Fatal(err)
		}
		if len(entries) != 1 {
			t.Errorf("after Write(%q) the folder holds %d entries, want only the token file", token, len(entries))
		}
	}
}

func TestRunFolderWriteRenamesANewFileOverTheOldOne(t *testing.T) {
	file, err := newRunFolder(hostRunFolders(newStateDir(t)), "task-1", rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	if err := file.WriteToken(tokenFileName, "first-fake-token"); err != nil {
		t.Fatal(err)
	}
	reader, err := os.Open(file.TokenPath())
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = reader.Close() }()

	if err := file.WriteToken(tokenFileName, "second-fake-token"); err != nil {
		t.Fatal(err)
	}

	got, err := io.ReadAll(reader)
	if err != nil || string(got) != "first-fake-token" {
		t.Errorf("a reader that opened the file before Write(second-fake-token) read %q, %v; want the first token whole", got, err)
	}
}

func TestRunFolderWriteLeavesTheStateFolderUnlistable(t *testing.T) {
	cases := []struct {
		name    string
		arrange func(t *testing.T, state string)
	}{
		{"a new state folder", func(*testing.T, string) {}},
		{"a state folder found at 0700", func(t *testing.T, state string) {
			if err := os.Mkdir(state, 0o700); err != nil {
				t.Fatal(err)
			}
			chmod(t, state, 0o700)
		}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			stateDir := newStateDir(t)
			state := filepath.Join(stateDir, taskStateFolder)
			tc.arrange(t, state)

			file := writtenRunFolder(t, stateDir, "task-1")

			wantMode(t, state, 0o300)
			wantMode(t, filepath.Dir(file.TokenPath()), 0o700)
			wantMode(t, file.TokenPath(), 0o600)
		})
	}
}

func TestRunFolderStateFolderCannotBeListed(t *testing.T) {
	if os.Geteuid() == 0 {
		t.Skip("root lists any folder")
	}
	stateDir := newStateDir(t)
	writtenRunFolder(t, stateDir, "task-1")

	entries, err := os.ReadDir(filepath.Join(stateDir, taskStateFolder))

	if !errors.Is(err, fs.ErrPermission) {
		t.Errorf("ReadDir of the state folder = %v, %v; want a permission error", entries, err)
	}
}

func TestRunFoldersOfTwoRunsOfOneTaskAreApart(t *testing.T) {
	stateDir := newStateDir(t)
	first := writtenRunFolder(t, stateDir, "task-1")
	second := writtenRunFolder(t, stateDir, "task-1")

	name := regexp.MustCompile(`^task-1-[0-9a-f]{32}$`)
	for _, file := range []runFolder{first, second} {
		if got := filepath.Base(filepath.Dir(file.TokenPath())); !name.MatchString(got) {
			t.Errorf("run folder = %q, want it to match %v", got, name)
		}
	}
	if first.TokenPath() == second.TokenPath() {
		t.Fatalf("both runs of one task got %s, want two different paths", first.TokenPath())
	}
	if err := first.Remove(); err != nil {
		t.Fatal(err)
	}
	if raw, err := os.ReadFile(second.TokenPath()); err != nil || string(raw) != "first-fake-token" {
		t.Errorf("the other run's token after Remove() = %q, %v; want it kept", raw, err)
	}
}

func TestNewRunFolderFailsWhenRandomnessDoes(t *testing.T) {
	failure := errors.New("no randomness")
	cases := []struct {
		name   string
		random io.Reader
		want   error
	}{
		{"a source that fails", iotest.ErrReader(failure), failure},
		{"a source that runs short", strings.NewReader("short"), io.ErrUnexpectedEOF},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got, err := newRunFolder(hostRunFolders(t.TempDir()), "task-1", tc.random)
			if !errors.Is(err, tc.want) || got != (runFolder{}) {
				t.Errorf("newRunFolder() = %+v, %v; want no file and %v", got, err, tc.want)
			}
		})
	}
}

func TestRunFolderErrorsDoNotNameItsFolder(t *testing.T) {
	file := writtenRunFolder(t, newStateDir(t), "task-1")
	if err := os.Remove(file.TokenPath()); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(file.TokenPath(), "in-the-way"), 0o700); err != nil {
		t.Fatal(err)
	}

	err := file.WriteToken(tokenFileName, "second-fake-token")

	if err == nil || strings.Contains(err.Error(), filepath.Base(filepath.Dir(file.TokenPath()))) {
		t.Errorf("Write() over a folder = %v, want an error that does not name the run folder", err)
	}
}

func TestRunFolderRemoveDeletesTheRunFolderWhateverTheModes(t *testing.T) {
	cases := []struct {
		name               string
		stateMode, runMode fs.FileMode
	}{
		{"as written", 0o300, 0o700},
		{"a state folder loosened", 0o700, 0o700},
		{"a state folder closed", 0o000, 0o700},
		{"a run folder closed", 0o300, 0o000},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			stateDir := newStateDir(t)
			state := filepath.Join(stateDir, taskStateFolder)
			file := writtenRunFolder(t, stateDir, "task-1")
			leaveCutWrite(t, file)
			chmod(t, filepath.Dir(file.TokenPath()), tc.runMode)
			chmod(t, state, tc.stateMode)

			for range 2 {
				if err := file.Remove(); err != nil {
					t.Fatalf("Remove() failed: %v", err)
				}
			}

			wantGone(t, filepath.Dir(file.TokenPath()))
			wantMode(t, state, 0o300)
		})
	}
}

func TestRunFolderRemoveOfNothingIsNotAnError(t *testing.T) {
	file, err := newRunFolder(hostRunFolders(t.TempDir()), "task-1", rand.Reader)
	if err != nil {
		t.Fatal(err)
	}

	if err := file.Remove(); err != nil {
		t.Errorf("Remove() with no state folder = %v, want nil", err)
	}
}

func TestRemoveRunFoldersDeletesEveryLeftover(t *testing.T) {
	stateDir := newStateDir(t)
	state := filepath.Join(stateDir, taskStateFolder)
	first := writtenRunFolder(t, stateDir, "task-1")
	second := writtenRunFolder(t, stateDir, "task-2")
	leaveCutWrite(t, second)
	chmod(t, state, 0o700)
	old := filepath.Join(state, "task-3")
	if err := os.Mkdir(old, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(old, tokenFileName), []byte("old-fake-token"), 0o600); err != nil {
		t.Fatal(err)
	}
	chmod(t, filepath.Dir(first.TokenPath()), 0o000)
	chmod(t, state, 0o000)

	for range 2 {
		if err := removeRunFolders(hostRunFolders(stateDir)); err != nil {
			t.Fatalf("removeRunFolders() failed: %v", err)
		}
	}

	wantGone(t, state)
}

func TestRemoveRunFoldersIgnoresAStateDirThatIsNotAbsolute(t *testing.T) {
	t.Chdir(t.TempDir())
	left := filepath.Join("state", taskStateFolder, "task-1")
	if err := os.MkdirAll(left, 0o700); err != nil {
		t.Fatal(err)
	}

	if err := removeRunFolders(hostRunFolders("state")); err != nil {
		t.Fatal(err)
	}

	if _, err := os.Stat(left); err != nil {
		t.Errorf("stat of %s after removeRunFolders(state) = %v, want it kept", left, err)
	}
}

func TestRunFoldersOfRunsAtOnceDoNotDisturbEachOther(t *testing.T) {
	stateDir := newStateDir(t)

	var runs sync.WaitGroup
	for i := range 8 {
		runs.Go(func() {
			for life := range 20 {
				file, err := newRunFolder(hostRunFolders(stateDir), fmt.Sprintf("task-%d", i%2), rand.Reader)
				if err != nil {
					t.Errorf("run %d life %d: newRunFolder() = %v, want no error", i, life, err)
					return
				}
				for _, token := range []string{"first-fake-token", "second-fake-token"} {
					if err := file.WriteToken(tokenFileName, token); err != nil {
						t.Errorf("run %d life %d: Write() failed: %v", i, life, err)
					}
				}
				if raw, err := os.ReadFile(file.TokenPath()); err != nil || string(raw) != "second-fake-token" {
					t.Errorf("run %d life %d: token = %q, %v; want %q, nil", i, life, raw, err, "second-fake-token")
				}
				if err := file.Remove(); err != nil {
					t.Errorf("run %d life %d: Remove() failed: %v", i, life, err)
				}
			}
		})
	}
	runs.Wait()

	state := filepath.Join(stateDir, taskStateFolder)
	wantMode(t, state, 0o300)
	chmod(t, state, 0o700)
	entries, err := os.ReadDir(state)
	if err != nil || len(entries) != 0 {
		t.Errorf("the state folder holds %v, %v after every run ended; want nothing", entries, err)
	}
}

func TestTheMaskerReadsAMailboxThatHoldsAnUnlistableStateFolder(t *testing.T) {
	stateDir := newStateDir(t)
	writtenRunFolder(t, stateDir, "task-1")
	outbox := filepath.Join(stateDir, "session-1", "outbox")
	if err := os.MkdirAll(outbox, 0o700); err != nil {
		t.Fatal(err)
	}
	envelope := filepath.Join(outbox, "q-1.json")
	if err := os.WriteFile(envelope, []byte(`{"question":"fake-secret-value"}`), 0o600); err != nil {
		t.Fatal(err)
	}
	masker := &mailbox.Masker{}
	masker.Protect([]string{"fake-secret-value"})

	if err := masker.MaskWaiting(stateDir); err != nil {
		t.Fatalf("MaskWaiting() failed: %v", err)
	}

	if raw, err := os.ReadFile(envelope); err != nil || strings.Contains(string(raw), "fake-secret-value") {
		t.Errorf("envelope = %s, %v; want the secret masked", raw, err)
	}
}

func TestNewRunFolderRefusesWhatNamesNoFolderOfTheTask(t *testing.T) {
	cases := []struct {
		name, stateDir, taskID string
	}{
		{"no state folder", "", "task-1"},
		{"a relative state folder", "state", "task-1"},
		{"a task id that leaves the folder", "/state", "../task-1"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got, err := newRunFolder(hostRunFolders(tc.stateDir), tc.taskID, rand.Reader)
			if !errors.Is(err, errNoTaskStateFolder) {
				t.Errorf("newRunFolder(%q, %q) = %+v, %v; want errNoTaskStateFolder", tc.stateDir, tc.taskID, got, err)
			}
		})
	}
}
