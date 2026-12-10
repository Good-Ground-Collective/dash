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

func newKeyFileStore(t *testing.T) (*keystore.Store, *fakeKeychain, keystore.File) {
	t.Helper()
	keys := &fakeKeychain{}
	file := keystore.File{Path: filepath.Join(t.TempDir(), "bench-daemon", "bench-api-key")}
	return keystore.NewWithKeyFile(keys, file), keys, file
}

func TestFileKeepsTheKeyReadableOnlyByItsOwner(t *testing.T) {
	file := keystore.File{Path: filepath.Join(t.TempDir(), "bench-daemon", "bench-api-key")}

	if err := file.SaveKey(t.Context(), key); err != nil {
		t.Fatalf("SaveKey() = %v", err)
	}

	fileInfo, err := os.Stat(file.Path)
	if err != nil {
		t.Fatal(err)
	}
	directoryInfo, err := os.Stat(filepath.Dir(file.Path))
	if err != nil {
		t.Fatal(err)
	}
	if fileInfo.Mode().Perm() != 0o600 || directoryInfo.Mode().Perm() != 0o700 {
		t.Errorf("file mode %v and directory mode %v, want 0600 and 0700", fileInfo.Mode().Perm(), directoryInfo.Mode().Perm())
	}
	if got, err := file.Key(t.Context()); err != nil || got != key {
		t.Errorf("Key() = %q, %v, want the key", got, err)
	}
	entries, err := os.ReadDir(filepath.Dir(file.Path))
	if err != nil || len(entries) != 1 {
		t.Errorf("directory holds %v, %v, want only the key file", entries, err)
	}
}

func TestFileWithoutAKeyReportsNoKey(t *testing.T) {
	file := keystore.File{Path: filepath.Join(t.TempDir(), "bench-api-key")}

	if _, err := file.Key(t.Context()); !errors.Is(err, keychain.ErrNoKey) {
		t.Errorf("Key() = %v, want keychain.ErrNoKey", err)
	}
	if err := file.DeleteKey(t.Context()); !errors.Is(err, keychain.ErrNoKey) {
		t.Errorf("DeleteKey() = %v, want keychain.ErrNoKey", err)
	}
}

func TestFileNamesItsPathAsTheKeyLocation(t *testing.T) {
	file := keystore.File{Path: filepath.Join(t.TempDir(), "bench-api-key")}

	if got := file.Location(); !strings.Contains(got, file.Path) {
		t.Errorf("Location() = %q, want it to name %s", got, file.Path)
	}
}

func TestStoreUsesTheKeychainUntilTheFileExists(t *testing.T) {
	store, keys, file := newKeyFileStore(t)

	pair(t, store, key)

	if keys.key != key || file.Exists() {
		t.Errorf("keychain key = %q, file exists = %v, want the keychain only", keys.key, file.Exists())
	}
}

func TestStoreReadsFromTheFileWheneverItExists(t *testing.T) {
	store, keys, file := newKeyFileStore(t)
	keys.key = "stale-keychain-key"
	if err := file.SaveKey(t.Context(), key); err != nil {
		t.Fatal(err)
	}

	got, err := store.Key(t.Context())

	if err != nil || got != key {
		t.Errorf("Key() = %q, %v, want the file's key", got, err)
	}
	if keys.reads != 0 {
		t.Errorf("keychain read %d times, want none", keys.reads)
	}
	if got := store.Location(); !strings.Contains(got, file.Path) {
		t.Errorf("Location() = %q, want it to name %s", got, file.Path)
	}
}

func TestPairingWithAnExistingFileWritesTheFileNotTheKeychain(t *testing.T) {
	store, keys, file := newKeyFileStore(t)
	if err := file.SaveKey(t.Context(), "old-key"); err != nil {
		t.Fatal(err)
	}
	keys.probeErr = errors.New("the login keychain is locked")

	pair(t, store, key)

	if got, _ := file.Key(t.Context()); got != key || keys.key != "" {
		t.Errorf("file key = %q, keychain key = %q, want the new key in the file only", got, keys.key)
	}
}

func TestPreferFileSendsAPairingToTheFileBeforeItExists(t *testing.T) {
	store, keys, file := newKeyFileStore(t)
	keys.key = "old-key"
	store.PreferFile()

	pair(t, store, key)

	if got, _ := file.Key(t.Context()); got != key || keys.key != "" {
		t.Errorf("file key = %q, keychain key = %q, want the new key in the file and none in the keychain", got, keys.key)
	}
}

func TestUnpairDeletesTheKeyFile(t *testing.T) {
	store, _, file := newKeyFileStore(t)
	if err := file.SaveKey(t.Context(), key); err != nil {
		t.Fatal(err)
	}

	if err := store.DeleteKey(t.Context()); err != nil {
		t.Fatalf("DeleteKey() = %v", err)
	}

	if file.Exists() {
		t.Error("the key file still exists after DeleteKey()")
	}
}

func TestMoveToFileMovesTheKeyAndDeletesTheKeychainItem(t *testing.T) {
	store, keys, file := newKeyFileStore(t)
	keys.key = key

	moved, err := store.MoveToFile(t.Context())

	if err != nil || !moved {
		t.Fatalf("MoveToFile() = %v, %v, want true, nil", moved, err)
	}
	if got, _ := file.Key(t.Context()); got != key || keys.key != "" {
		t.Errorf("file key = %q, keychain key = %q, want the key in the file only", got, keys.key)
	}
}

func TestMoveToFileOnALockedKeychainWritesNothing(t *testing.T) {
	store, keys, file := newKeyFileStore(t)
	keys.key = key
	keys.readErr = keychain.ErrLocked

	moved, err := store.MoveToFile(t.Context())

	if moved || !errors.Is(err, keychain.ErrLocked) {
		t.Errorf("MoveToFile() = %v, %v, want false and keychain.ErrLocked", moved, err)
	}
	if _, statErr := os.Stat(filepath.Dir(file.Path)); statErr == nil {
		t.Error("a refused move created the key directory")
	}
	if keys.key != key || keys.deletes != 0 {
		t.Errorf("keychain key = %q after %d deletes, want the item left in place", keys.key, keys.deletes)
	}
}

func TestMoveToFileWithoutAKeyReportsNoKey(t *testing.T) {
	store, _, file := newKeyFileStore(t)

	moved, err := store.MoveToFile(t.Context())

	if moved || !errors.Is(err, keychain.ErrNoKey) || file.Exists() {
		t.Errorf("MoveToFile() = %v, %v with file existing = %v, want false and keychain.ErrNoKey", moved, err, file.Exists())
	}
}

func TestMoveToFileWhenTheFileExistsLeavesTheKeychainAlone(t *testing.T) {
	store, keys, file := newKeyFileStore(t)
	if err := file.SaveKey(t.Context(), key); err != nil {
		t.Fatal(err)
	}

	moved, err := store.MoveToFile(t.Context())

	if moved || err != nil {
		t.Errorf("MoveToFile() = %v, %v, want false, nil", moved, err)
	}
	if keys.reads != 0 || keys.deletes != 0 {
		t.Errorf("keychain read %d times and deleted %d times, want untouched", keys.reads, keys.deletes)
	}
}

func TestMoveToFileKeepsTheKeyInTheFileWhenTheKeychainItemWillNotDelete(t *testing.T) {
	store, keys, file := newKeyFileStore(t)
	keys.key = key
	keys.deleteErr = errors.New("security: item is protected")

	moved, err := store.MoveToFile(t.Context())

	if !moved || err == nil {
		t.Fatalf("MoveToFile() = %v, %v, want true and an error naming the leftover item", moved, err)
	}
	if got, _ := file.Key(t.Context()); got != key {
		t.Errorf("file key = %q, want the key kept in the file", got)
	}
	if strings.Contains(err.Error(), key) {
		t.Errorf("error %q shows the key", err)
	}
}

func TestMoveToFileWithoutAKeyFileIsRefused(t *testing.T) {
	store := keystore.New(&fakeKeychain{key: key}, nil)

	if _, err := store.MoveToFile(t.Context()); !errors.Is(err, keystore.ErrNoKeyFile) {
		t.Errorf("MoveToFile() = %v, want keystore.ErrNoKeyFile", err)
	}
}

func TestSaveKeyTightensAnExistingKeyDirectory(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "keys")
	if err := os.Mkdir(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(dir, 0o755); err != nil {
		t.Fatal(err)
	}

	file := keystore.File{Path: filepath.Join(dir, "bench.key")}
	if err := file.SaveKey(t.Context(), "test-key-value"); err != nil {
		t.Fatalf("SaveKey: %v", err)
	}

	info, err := os.Stat(dir)
	if err != nil {
		t.Fatal(err)
	}
	if got := info.Mode().Perm(); got != 0o700 {
		t.Errorf("key directory mode = %o, want 700", got)
	}
}
