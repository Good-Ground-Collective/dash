// Package atomicfile replaces files so a reader never sees one half written.
package atomicfile

import (
	"fmt"
	"os"
	"path/filepath"
)

// Write puts content in target with mode perm. It builds the file under a
// dot-name in the same folder, which readers that skip dot-files never list,
// and renames it into place, creating the folder if needed. The temporary file
// is created exclusively under a random name, so a planted link cannot
// redirect the write. A failed write leaves no temporary file behind.
func Write(target string, content []byte, perm os.FileMode) error {
	folder := filepath.Dir(target)
	if err := os.MkdirAll(folder, 0o755); err != nil {
		return fmt.Errorf("create %s: %w", folder, err)
	}

	f, err := os.CreateTemp(folder, "."+filepath.Base(target)+".*.tmp")
	if err != nil {
		return fmt.Errorf("write %s: %w", target, err)
	}
	temporary := f.Name()
	if err := writeAndClose(f, content, perm); err != nil {
		_ = os.Remove(temporary)
		return fmt.Errorf("write %s: %w", target, err)
	}
	if err := os.Rename(temporary, target); err != nil {
		_ = os.Remove(temporary)
		return fmt.Errorf("save %s: %w", target, err)
	}
	return nil
}

func writeAndClose(f *os.File, content []byte, perm os.FileMode) error {
	if err := f.Chmod(perm); err != nil {
		_ = f.Close()
		return err
	}
	if _, err := f.Write(content); err != nil {
		_ = f.Close()
		return err
	}
	return f.Close()
}
