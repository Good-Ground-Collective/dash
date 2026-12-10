// Package keystore decides where the bench key lives. It prefers the system
// keychain and, on a headless Linux machine that has none, falls back to a
// systemd credential, so the key is not in a file in readable form. The one
// exception is a headless macOS bench, whose LaunchDaemon cannot reach the
// login keychain: there the key lives in a file only the bench user can read.
package keystore

import (
	"context"
	"errors"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/keychain"
)

type holder interface {
	SaveProbe(ctx context.Context) error
	DeleteProbe(ctx context.Context) error
	Key(ctx context.Context) (string, error)
	SaveKey(ctx context.Context, key string) error
	DeleteKey(ctx context.Context) error
	Location() string
}

type credentialHolder interface {
	holder
	Exists() bool
}

// Store keeps the key in the system keychain, in a systemd credential when
// the keychain cannot be used, or in a key file on a headless macOS bench.
// Probing picks the store; the credential or key file's presence says
// afterwards which one holds the key, so reading, status and unpairing need no
// record of the choice.
type Store struct {
	keychain    holder
	credentials credentialHolder
	file        credentialHolder
	chosen      holder
	preferFile  bool
}

// New returns a Store over the keychain and, when credentials is not nil, the
// systemd credential fallback.
func New(keychain holder, credentials credentialHolder) *Store {
	return &Store{keychain: keychain, credentials: credentials, chosen: keychain}
}

// NewWithKeyFile returns a Store over the keychain and a key file, for a macOS
// bench. The key lives in the keychain until the file exists, and in the file
// from then on, whatever the keychain says.
func NewWithKeyFile(keychain holder, file credentialHolder) *Store {
	return &Store{keychain: keychain, file: file, chosen: keychain}
}

// SaveProbe tries the keychain first, then the systemd credential, and keeps
// whichever works for SaveKey. A key file that exists, or that PreferFile asked
// for, is used without trying the keychain. When neither works it returns an
// *UnavailableError naming both ways to fix that.
func (s *Store) SaveProbe(ctx context.Context) error {
	if s.file != nil && (s.preferFile || s.file.Exists()) {
		if err := s.file.SaveProbe(ctx); err != nil {
			return err
		}
		s.chosen = s.file
		return nil
	}

	keychainErr := s.keychain.SaveProbe(ctx)
	if keychainErr == nil {
		s.chosen = s.keychain
		return nil
	}
	if s.credentials == nil {
		return keychainErr
	}

	credentialsErr := s.credentials.SaveProbe(ctx)
	if credentialsErr != nil {
		return &UnavailableError{Keychain: keychainErr, Credentials: credentialsErr}
	}
	s.chosen = s.credentials
	return nil
}

// DeleteProbe removes the test item from the store SaveProbe chose.
func (s *Store) DeleteProbe(ctx context.Context) error {
	return s.chosen.DeleteProbe(ctx)
}

// Key returns the key from whichever store holds it, or keychain.ErrNoKey when
// the bench is not paired.
func (s *Store) Key(ctx context.Context) (string, error) {
	return s.holding().Key(ctx)
}

// SaveKey stores the key in the store SaveProbe chose and removes any key an
// earlier pairing left in the other one.
func (s *Store) SaveKey(ctx context.Context, key string) error {
	if err := s.chosen.SaveKey(ctx, key); err != nil {
		return err
	}
	return s.clearOther(ctx)
}

// DeleteKey removes the key from whichever store holds it, or returns
// keychain.ErrNoKey when there was none.
func (s *Store) DeleteKey(ctx context.Context) error {
	return s.holding().DeleteKey(ctx)
}

// Location says where the key is.
func (s *Store) Location() string {
	return s.holding().Location()
}

func (s *Store) holding() holder {
	if s.file != nil && s.file.Exists() {
		return s.file
	}
	if s.credentials != nil && s.credentials.Exists() {
		return s.credentials
	}
	return s.keychain
}

// clearOther drops the key an earlier pairing left behind in the store that was
// not chosen. A keychain that cannot be reached holds no key the daemon could
// read, so its failure does not fail the pairing.
func (s *Store) clearOther(ctx context.Context) error {
	if s.file != nil && s.chosen == s.file {
		_ = s.keychain.DeleteKey(ctx)
		return nil
	}
	if s.credentials == nil {
		return nil
	}
	if s.chosen == s.credentials {
		_ = s.keychain.DeleteKey(ctx)
		return nil
	}
	if err := s.credentials.DeleteKey(ctx); err != nil && !errors.Is(err, keychain.ErrNoKey) {
		return err
	}
	return nil
}
