package tasks

import (
	"errors"
	"io"
	"os"
	"path/filepath"
	"testing"
)

func TestTokenFileHoldsOnlyTheTokenForItsOwnerAlone(t *testing.T) {
	file, err := newTokenFile(t.TempDir(), "task-1")
	if err != nil {
		t.Fatal(err)
	}

	for _, token := range []string{"first-fake-token", "second-fake-token"} {
		if err := file.Write(token); err != nil {
			t.Fatalf("Write(%q) failed: %v", token, err)
		}
		raw, err := os.ReadFile(file.Path())
		if err != nil || string(raw) != token {
			t.Errorf("after Write(%q) the file = %q, %v; want %q, nil", token, raw, err, token)
		}
		info, err := os.Stat(file.Path())
		if err != nil {
			t.Fatal(err)
		}
		if got := info.Mode().Perm(); got != 0o600 {
			t.Errorf("after Write(%q) mode = %v, want 0600", token, got)
		}
		entries, err := os.ReadDir(filepath.Dir(file.Path()))
		if err != nil {
			t.Fatal(err)
		}
		if len(entries) != 1 {
			t.Errorf("after Write(%q) the folder holds %d entries, want only the token file", token, len(entries))
		}
	}
}

func TestTokenFileWriteRenamesANewFileOverTheOldOne(t *testing.T) {
	file, err := newTokenFile(t.TempDir(), "task-1")
	if err != nil {
		t.Fatal(err)
	}
	if err := file.Write("first-fake-token"); err != nil {
		t.Fatal(err)
	}
	reader, err := os.Open(file.Path())
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = reader.Close() }()

	if err := file.Write("second-fake-token"); err != nil {
		t.Fatal(err)
	}

	got, err := io.ReadAll(reader)
	if err != nil || string(got) != "first-fake-token" {
		t.Errorf("a reader that opened the file before Write(second-fake-token) read %q, %v; want the first token whole", got, err)
	}
}

func TestTokenFileRemoveDeletesTheTokenAndWhatACutWriteLeft(t *testing.T) {
	stateDir := t.TempDir()
	file, err := newTokenFile(stateDir, "task-1")
	if err != nil {
		t.Fatal(err)
	}
	if err := file.Write("first-fake-token"); err != nil {
		t.Fatal(err)
	}
	left := filepath.Join(filepath.Dir(file.Path()), ".github-token.123.tmp")
	if err := os.WriteFile(left, []byte("cut-fake-token"), 0o600); err != nil {
		t.Fatal(err)
	}

	for range 2 {
		if err := file.Remove(); err != nil {
			t.Fatalf("Remove() failed: %v", err)
		}
	}

	if _, err := os.Stat(filepath.Dir(file.Path())); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("stat of the task's state folder after Remove() = %v, want it gone", err)
	}
}

func TestNewTokenFileRefusesWhatNamesNoFolderOfTheTask(t *testing.T) {
	cases := []struct {
		name, stateDir, taskID string
	}{
		{"no state folder", "", "task-1"},
		{"a relative state folder", "state", "task-1"},
		{"a task id that leaves the folder", "/state", "../task-1"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got, err := newTokenFile(tc.stateDir, tc.taskID)
			if !errors.Is(err, errNoTaskStateFolder) {
				t.Errorf("newTokenFile(%q, %q) = %+v, %v; want errNoTaskStateFolder", tc.stateDir, tc.taskID, got, err)
			}
		})
	}
}
