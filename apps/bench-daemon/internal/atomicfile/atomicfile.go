// Package atomicfile replaces files so a reader never sees one half written.
package atomicfile

import (
	"fmt"
	"os"
	"path/filepath"
	"strconv"
)

// Write puts content in target with mode perm. It builds the file under a
// dot-name in the same folder, which readers that skip dot-files never list,
// and renames it into place, creating the folder if needed. A failed write
// leaves no temporary file behind.
func Write(target string, content []byte, perm os.FileMode) error {
	folder := filepath.Dir(target)
	if err := os.MkdirAll(folder, 0o755); err != nil {
		return fmt.Errorf("create %s: %w", folder, err)
	}

	temporary := filepath.Join(folder, "."+filepath.Base(target)+"."+strconv.Itoa(os.Getpid())+".tmp")
	if err := os.WriteFile(temporary, content, perm); err != nil {
		_ = os.Remove(temporary)
		return fmt.Errorf("write %s: %w", target, err)
	}
	if err := os.Chmod(temporary, perm); err != nil {
		_ = os.Remove(temporary)
		return fmt.Errorf("write %s: %w", target, err)
	}
	if err := os.Rename(temporary, target); err != nil {
		_ = os.Remove(temporary)
		return fmt.Errorf("save %s: %w", target, err)
	}
	return nil
}
