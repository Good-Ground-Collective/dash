package keystore

import (
	"context"
	"errors"
	"fmt"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/keychain"
)

// ErrNoKeyFile means the Store was built without a key file, so it cannot
// hold the key in one.
var ErrNoKeyFile = errors.New("this machine keeps the bench key in its keychain, not in a file")

// FilePath is where the key file is, or empty when the Store has none.
func (s *Store) FilePath() string {
	file, ok := s.file.(File)
	if !ok {
		return ""
	}
	return file.Path
}

// PreferFile makes the next pairing keep the key in the file even when the
// file does not exist yet, as a bench whose headless service is installed
// needs after it was unpaired.
func (s *Store) PreferFile() {
	s.preferFile = s.file != nil
}

// MoveToFile moves the key from the keychain into the file and deletes the
// keychain item, so a service that cannot reach the keychain can read it. It
// reports false, touching nothing, when the file already exists. It returns
// the keychain's error, such as keychain.ErrLocked or keychain.ErrNoKey, before
// writing anything when the key cannot be read.
func (s *Store) MoveToFile(ctx context.Context) (bool, error) {
	if s.file == nil {
		return false, ErrNoKeyFile
	}
	if s.file.Exists() {
		return false, nil
	}

	key, err := s.keychain.Key(ctx)
	if err != nil {
		return false, err
	}
	if err := s.file.SaveKey(ctx, key); err != nil {
		return false, err
	}

	if err := s.keychain.DeleteKey(ctx); err != nil && !errors.Is(err, keychain.ErrNoKey) {
		return true, fmt.Errorf("the key is now in %s but the keychain item was not removed: %w", s.FilePath(), err)
	}
	return true, nil
}
