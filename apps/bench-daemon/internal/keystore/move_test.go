package keystore_test

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/keychain"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/keystore"
)

func TestPreferFileSendsAPairingToTheFileBeforeItExists(t *testing.T) {
	store, keys, file := newKeyFileStore(t)
	keys.key = "old-key"
	store.PreferFile()

	pair(t, store, key)

	if got := readFileKey(t, file); got != key {
		t.Errorf("file key = %q, want %q", got, key)
	}
	if keys.key != "" {
		t.Errorf("keychain key = %q, want none", keys.key)
	}
}

func TestCopyToFile(t *testing.T) {
	tests := []struct {
		name            string
		keychainKey     string
		readErr         error
		fileExists      bool
		wantCopied      bool
		wantErr         error
		wantFileKey     string
		wantKeychainKey string
		wantDirCreated  bool
		wantReads       int
	}{
		{
			name:            "copies the key and leaves the keychain item",
			keychainKey:     key,
			wantCopied:      true,
			wantFileKey:     key,
			wantKeychainKey: key,
			wantDirCreated:  true,
			wantReads:       1,
		},
		{
			name:            "a locked keychain writes nothing",
			keychainKey:     key,
			readErr:         keychain.ErrLocked,
			wantErr:         keychain.ErrLocked,
			wantKeychainKey: key,
			wantReads:       1,
		},
		{
			name:      "without a key reports no key",
			wantErr:   keychain.ErrNoKey,
			wantReads: 1,
		},
		{
			name:            "when the file exists leaves the keychain alone",
			keychainKey:     key,
			fileExists:      true,
			wantFileKey:     key,
			wantKeychainKey: key,
			wantDirCreated:  true,
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			store, keys, file := newKeyFileStore(t)
			keys.key = tt.keychainKey
			keys.readErr = tt.readErr
			if tt.fileExists {
				if err := file.SaveKey(t.Context(), key); err != nil {
					t.Fatal(err)
				}
			}

			copied, err := store.CopyToFile(t.Context())

			if !errors.Is(err, tt.wantErr) {
				t.Errorf("CopyToFile() error = %v, want %v", err, tt.wantErr)
			}
			if copied != tt.wantCopied {
				t.Errorf("CopyToFile() copied = %v, want %v", copied, tt.wantCopied)
			}
			if _, statErr := os.Stat(filepath.Dir(file.Path)); (statErr == nil) != tt.wantDirCreated {
				t.Errorf("key directory exists = %v (Stat error %v), want %v", statErr == nil, statErr, tt.wantDirCreated)
			}
			if got := readFileKey(t, file); got != tt.wantFileKey {
				t.Errorf("file key = %q, want %q", got, tt.wantFileKey)
			}
			if keys.key != tt.wantKeychainKey {
				t.Errorf("keychain key = %q, want %q", keys.key, tt.wantKeychainKey)
			}
			if keys.deletes != 0 {
				t.Errorf("keychain deletes = %d, want 0", keys.deletes)
			}
			if keys.reads != tt.wantReads {
				t.Errorf("keychain reads = %d, want %d", keys.reads, tt.wantReads)
			}
		})
	}
}

func readFileKey(t *testing.T, file keystore.File) string {
	t.Helper()
	if !file.Exists() {
		return ""
	}
	got, err := file.Key(t.Context())
	if err != nil {
		t.Fatalf("Key() = %v", err)
	}
	return got
}

func TestForgetKeychainKeyDeletesTheItem(t *testing.T) {
	store, keys, _ := newKeyFileStore(t)
	keys.key = key

	if err := store.ForgetKeychainKey(t.Context()); err != nil {
		t.Fatalf("ForgetKeychainKey() = %v", err)
	}
	if keys.key != "" {
		t.Errorf("keychain key = %q, want the item deleted", keys.key)
	}
}

func TestForgetKeychainKeyIgnoresAMissingItem(t *testing.T) {
	store, keys, _ := newKeyFileStore(t)
	keys.deleteErr = keychain.ErrNoKey

	if err := store.ForgetKeychainKey(t.Context()); err != nil {
		t.Errorf("ForgetKeychainKey() = %v, want nil", err)
	}
}

func TestForgetKeychainKeyTrustsAnItemThatIsGoneDespiteAnError(t *testing.T) {
	store, keys, _ := newKeyFileStore(t)
	keys.deleteErr = errors.New("security: interrupted after the delete")

	if err := store.ForgetKeychainKey(t.Context()); err != nil {
		t.Errorf("ForgetKeychainKey() with the item already gone = %v, want nil so the key file is kept", err)
	}
}

func TestDiscardFileRemovesTheCopy(t *testing.T) {
	store, keys, file := newKeyFileStore(t)
	keys.key = key
	if _, err := store.CopyToFile(t.Context()); err != nil {
		t.Fatal(err)
	}

	if err := store.DiscardFile(t.Context()); err != nil {
		t.Errorf("DiscardFile() = %v, want nil", err)
	}
	if file.Exists() {
		t.Error("file exists after DiscardFile(), want none")
	}
	if err := store.DiscardFile(t.Context()); err != nil {
		t.Errorf("DiscardFile() on a missing file = %v, want nil", err)
	}
}

func TestForgetKeychainKeyNamesTheLeftoverItemWithoutTheKey(t *testing.T) {
	store, keys, _ := newKeyFileStore(t)
	keys.key = key
	keys.deleteErr = errors.New("security: item is protected")

	err := store.ForgetKeychainKey(t.Context())

	if err == nil {
		t.Fatal("ForgetKeychainKey() = nil, want an error naming the leftover item")
	}
	if got, want := err.Error(), "keychain item was not removed"; !strings.Contains(got, want) {
		t.Fatalf("ForgetKeychainKey() = %q, want it to contain %q", got, want)
	}
	if strings.Contains(err.Error(), key) {
		t.Errorf("error %q shows the key", err)
	}
}

func TestCopyToFileWithoutAKeyFileIsRefused(t *testing.T) {
	store := keystore.New(&fakeKeychain{key: key}, nil)

	if _, err := store.CopyToFile(t.Context()); !errors.Is(err, keystore.ErrNoKeyFile) {
		t.Errorf("CopyToFile() = %v, want keystore.ErrNoKeyFile", err)
	}
}
