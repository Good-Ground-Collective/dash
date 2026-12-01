// Package keystore decides where the bench key lives. It prefers the system
// keychain and, on a headless Linux machine that has none, falls back to a
// systemd credential, so the key is never in a file in readable form.
package keystore

import (
	"errors"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/keychain"
)

type holder interface {
	SaveProbe() error
	DeleteProbe() error
	Key() (string, error)
	SaveKey(key string) error
	DeleteKey() error
	Location() string
}

type credentialHolder interface {
	holder
	Exists() bool
}

// Store keeps the key in the system keychain, or in a systemd credential when
// the keychain cannot be used. Probing picks the store; the credential file's
// presence says afterwards which one holds the key, so reading, status and
// unpairing need no record of the choice.
type Store struct {
	keychain    holder
	credentials credentialHolder
	chosen      holder
}

// New returns a Store over the keychain and, when credentials is not nil, the
// systemd credential fallback.
func New(keychain holder, credentials credentialHolder) *Store {
	return &Store{keychain: keychain, credentials: credentials, chosen: keychain}
}

// SaveProbe tries the keychain first, then the systemd credential, and keeps
// whichever works for SaveKey. When neither works it returns an
// *UnavailableError naming both ways to fix that.
func (s *Store) SaveProbe() error {
	keychainErr := s.keychain.SaveProbe()
	if keychainErr == nil {
		s.chosen = s.keychain
		return nil
	}
	if s.credentials == nil {
		return keychainErr
	}

	credentialsErr := s.credentials.SaveProbe()
	if credentialsErr != nil {
		return &UnavailableError{Keychain: keychainErr, Credentials: credentialsErr}
	}
	s.chosen = s.credentials
	return nil
}

// DeleteProbe removes the test item from the store SaveProbe chose.
func (s *Store) DeleteProbe() error {
	return s.chosen.DeleteProbe()
}

// Key returns the key from whichever store holds it, or keychain.ErrNoKey when
// the bench is not paired.
func (s *Store) Key() (string, error) {
	return s.holding().Key()
}

// SaveKey stores the key in the store SaveProbe chose and removes any key an
// earlier pairing left in the other one.
func (s *Store) SaveKey(key string) error {
	if err := s.chosen.SaveKey(key); err != nil {
		return err
	}
	return s.clearOther()
}

// DeleteKey removes the key from whichever store holds it, or returns
// keychain.ErrNoKey when there was none.
func (s *Store) DeleteKey() error {
	return s.holding().DeleteKey()
}

// Location says where the key is.
func (s *Store) Location() string {
	return s.holding().Location()
}

func (s *Store) holding() holder {
	if s.credentials != nil && s.credentials.Exists() {
		return s.credentials
	}
	return s.keychain
}

// clearOther drops the key an earlier pairing left behind in the store that was
// not chosen. A keychain that cannot be reached holds no key the daemon could
// read, so its failure does not fail the pairing.
func (s *Store) clearOther() error {
	if s.credentials == nil {
		return nil
	}
	if s.chosen == s.credentials {
		_ = s.keychain.DeleteKey()
		return nil
	}
	if err := s.credentials.DeleteKey(); err != nil && !errors.Is(err, keychain.ErrNoKey) {
		return err
	}
	return nil
}
