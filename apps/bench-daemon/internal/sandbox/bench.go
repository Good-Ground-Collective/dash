package sandbox

import (
	"crypto/rand"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

const benchValueFile = "bench-id"

var benchValueShape = regexp.MustCompile(`^[A-Z2-7]{26}$`)

// BenchValue answers the random value kept in dir that marks what this bench
// creates, making it when there is none. Processes that make it at once all
// answer the one that was kept. A file that holds anything else is an error,
// and is left as it is.
func BenchValue(dir string) (string, error) {
	path := filepath.Join(dir, benchValueFile)
	value, err := readBenchValue(path)
	if !errors.Is(err, fs.ErrNotExist) {
		return value, err
	}
	if err := keepBenchValue(path, rand.Text()); err != nil {
		return "", fmt.Errorf("keep the bench's value: %w", err)
	}
	return readBenchValue(path)
}

func readBenchValue(path string) (string, error) {
	content, err := os.ReadFile(path)
	if err != nil {
		return "", fmt.Errorf("read the bench's value: %w", err)
	}
	value := strings.TrimSpace(string(content))
	if !benchValueShape.MatchString(value) {
		return "", fmt.Errorf("the file %s does not hold a bench value, so delete it", path)
	}
	return value, nil
}

// keepBenchValue writes value at path unless a file is already there. It is
// written whole under another name first, so no reader finds half of it.
func keepBenchValue(path, value string) (err error) {
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return err
	}
	temporary, err := os.CreateTemp(filepath.Dir(path), "."+benchValueFile+".*")
	if err != nil {
		return err
	}
	defer func() { _ = os.Remove(temporary.Name()) }()

	_, writeErr := temporary.WriteString(value + "\n")
	if err := errors.Join(writeErr, temporary.Sync(), temporary.Close()); err != nil {
		return err
	}
	if err := os.Link(temporary.Name(), path); err != nil && !errors.Is(err, fs.ErrExist) {
		return err
	}
	return nil
}
