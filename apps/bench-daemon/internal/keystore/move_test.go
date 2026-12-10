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

	if got, _ := file.Key(t.Context()); got != key || keys.key != "" {
		t.Errorf("file key = %q, keychain key = %q, want the new key in the file and none in the keychain", got, keys.key)
	}
}

func TestCopyToFileCopiesTheKeyAndLeavesTheKeychainItem(t *testing.T) {
	store, keys, file := newKeyFileStore(t)
	keys.key = key

	copied, err := store.CopyToFile(t.Context())

	if err != nil || !copied {
		t.Fatalf("CopyToFile() = %v, %v, want true, nil", copied, err)
	}
	if got, _ := file.Key(t.Context()); got != key || keys.key != key || keys.deletes != 0 {
		t.Errorf("file key = %q, keychain key = %q after %d deletes, want the key in both", got, keys.key, keys.deletes)
	}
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

	if err := store.DiscardFile(t.Context()); err != nil || file.Exists() {
		t.Errorf("DiscardFile() = %v with file existing = %v, want nil and no file", err, file.Exists())
	}
	if err := store.DiscardFile(t.Context()); err != nil {
		t.Errorf("DiscardFile() on a missing file = %v, want nil", err)
	}
}

func TestCopyToFileOnALockedKeychainWritesNothing(t *testing.T) {
	store, keys, file := newKeyFileStore(t)
	keys.key = key
	keys.readErr = keychain.ErrLocked

	copied, err := store.CopyToFile(t.Context())

	if copied || !errors.Is(err, keychain.ErrLocked) {
		t.Errorf("CopyToFile() = %v, %v, want false and keychain.ErrLocked", copied, err)
	}
	if _, statErr := os.Stat(filepath.Dir(file.Path)); statErr == nil {
		t.Error("a refused copy created the key directory")
	}
	if keys.key != key || keys.deletes != 0 {
		t.Errorf("keychain key = %q after %d deletes, want the item left in place", keys.key, keys.deletes)
	}
}

func TestCopyToFileWithoutAKeyReportsNoKey(t *testing.T) {
	store, _, file := newKeyFileStore(t)

	copied, err := store.CopyToFile(t.Context())

	if copied || !errors.Is(err, keychain.ErrNoKey) || file.Exists() {
		t.Errorf("CopyToFile() = %v, %v with file existing = %v, want false and keychain.ErrNoKey", copied, err, file.Exists())
	}
}

func TestCopyToFileWhenTheFileExistsLeavesTheKeychainAlone(t *testing.T) {
	store, keys, file := newKeyFileStore(t)
	if err := file.SaveKey(t.Context(), key); err != nil {
		t.Fatal(err)
	}

	copied, err := store.CopyToFile(t.Context())

	if copied || err != nil {
		t.Errorf("CopyToFile() = %v, %v, want false, nil", copied, err)
	}
	if keys.reads != 0 || keys.deletes != 0 {
		t.Errorf("keychain read %d times and deleted %d times, want untouched", keys.reads, keys.deletes)
	}
}

func TestForgetKeychainKeyNamesTheLeftoverItemWithoutTheKey(t *testing.T) {
	store, keys, _ := newKeyFileStore(t)
	keys.key = key
	keys.deleteErr = errors.New("security: item is protected")

	err := store.ForgetKeychainKey(t.Context())

	if err == nil || !strings.Contains(err.Error(), "keychain item was not removed") {
		t.Fatalf("ForgetKeychainKey() = %v, want an error naming the leftover item", err)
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
