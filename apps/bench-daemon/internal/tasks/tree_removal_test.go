package tasks

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"testing"
)

// endingContext is done once its error has been asked for more than left times.
type endingContext struct {
	context.Context
	left *int
}

func (c endingContext) Err() error {
	if *c.left--; *c.left < 0 {
		return context.DeadlineExceeded
	}
	return nil
}

func countFiles(t *testing.T, dir string) int {
	t.Helper()

	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	return len(entries)
}

func TestRemoveTreeStopsInsideAWideFolderAndCarriesOnLater(t *testing.T) {
	const files = 1500
	top := filepath.Join(t.TempDir(), "task")
	wide := filepath.Join(top, "wide")
	if err := os.MkdirAll(wide, 0o700); err != nil {
		t.Fatal(err)
	}
	for i := range files {
		if err := os.WriteFile(filepath.Join(wide, fmt.Sprint(i)), nil, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	_ = os.MkdirAll(filepath.Join(top, "not utf-8 \xff", "inner \xfe", "innermost"), 0o700)
	checks := 100

	err := removeTree(endingContext{t.Context(), &checks}, top)

	if !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("removeTree() = %v, want the context's error", err)
	}
	if left := countFiles(t, wide); left == 0 || left >= files {
		t.Errorf("%d of %d files are left, want only some of them removed", left, files)
	}
	if err := removeTree(t.Context(), top); err != nil {
		t.Fatalf("removeTree() later = %v", err)
	}
	if _, err := os.Lstat(top); !errors.Is(err, fs.ErrNotExist) {
		t.Errorf("Lstat() = %v, want the folder gone", err)
	}
}
