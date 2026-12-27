// Package runstatetest makes the kind of folders a hostile task run can leave.
package runstatetest

import (
	"os"
	"testing"
)

// Level is the name of the folder inside each level Nest makes.
const Level = "level"

// Nest makes levels folders inside each other, the first directly in dir, far
// deeper than a path can reach. It calls plant, when there is one, for each
// level with the folder that holds it, and with access to the level itself for
// the last time. The caller has the tree removed.
func Nest(tb testing.TB, dir string, levels int, plant func(level int, parent *os.Root)) {
	tb.Helper()

	parent, err := os.OpenRoot(dir)
	if err != nil {
		tb.Fatal(err)
	}
	folder := makeLevel(tb, parent)
	for level := range levels {
		child := folder
		if level < levels-1 {
			child = makeLevel(tb, folder)
		}
		if plant != nil {
			plant(level, parent)
		}
		_ = parent.Close()
		parent, folder = folder, child
	}
	_ = parent.Close()
}

func makeLevel(tb testing.TB, parent *os.Root) *os.Root {
	tb.Helper()
	if err := parent.Mkdir(Level, 0o700); err != nil {
		tb.Fatal(err)
	}
	folder, err := parent.OpenRoot(Level)
	if err != nil {
		tb.Fatal(err)
	}
	return folder
}
