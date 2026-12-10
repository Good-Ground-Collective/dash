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

// CopyToFile copies the key from the keychain into the file, leaving the
// keychain item in place so a failure later in the install loses nothing. It
// reports false, touching nothing, when the file already exists. It returns
// the keychain's error, such as keychain.ErrLocked or keychain.ErrNoKey,
// before writing anything when the key cannot be read.
func (s *Store) CopyToFile(ctx context.Context) (bool, error) {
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
	return true, nil
}

// DiscardFile removes the key file a CopyToFile wrote, when the install that
// wanted it failed. A file that is already gone is not an error.
func (s *Store) DiscardFile(ctx context.Context) error {
	if s.file == nil {
		return ErrNoKeyFile
	}
	if err := s.file.DeleteKey(ctx); err != nil && !errors.Is(err, keychain.ErrNoKey) {
		return err
	}
	return nil
}

// ForgetKeychainKey deletes the keychain item once the key file is safely in
// the user's hands. When it fails the caller discards the copy, so the
// keychain stays the only holder. A keychain with no item is not an error,
// including after a delete that failed but still removed the item, so the
// caller never discards the copy once the file is the key's only home.
func (s *Store) ForgetKeychainKey(ctx context.Context) error {
	err := s.keychain.DeleteKey(ctx)
	if err == nil || errors.Is(err, keychain.ErrNoKey) {
		return nil
	}
	if _, readErr := s.keychain.Key(ctx); errors.Is(readErr, keychain.ErrNoKey) {
		return nil
	}
	return fmt.Errorf("the keychain item was not removed: %w", err)
}
