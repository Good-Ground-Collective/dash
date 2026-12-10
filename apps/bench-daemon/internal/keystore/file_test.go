package keystore_test

import (
	"errors"
	"os"
	"path/filepath"
	"strconv"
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

func TestSaveKeyDoesNotFollowALinkAtTheOldTemporaryName(t *testing.T) {
	file := keystore.File{Path: filepath.Join(t.TempDir(), "bench-daemon", "bench-api-key")}
	if err := os.MkdirAll(filepath.Dir(file.Path), 0o700); err != nil {
		t.Fatal(err)
	}
	sentinel := filepath.Join(t.TempDir(), "sentinel")
	if err := os.WriteFile(sentinel, []byte("untouched"), 0o644); err != nil {
		t.Fatal(err)
	}
	old := filepath.Join(filepath.Dir(file.Path), "."+filepath.Base(file.Path)+"."+strconv.Itoa(os.Getpid())+".tmp")
	if err := os.Symlink(sentinel, old); err != nil {
		t.Fatal(err)
	}

	if err := file.SaveKey(t.Context(), key); err != nil {
		t.Fatalf("SaveKey() = %v", err)
	}

	content, err := os.ReadFile(sentinel)
	info, statErr := os.Stat(sentinel)
	if err != nil || statErr != nil || string(content) != "untouched" || info.Mode().Perm() != 0o644 {
		t.Errorf("sentinel = %q, %v, mode %v, want it unchanged", content, err, info.Mode().Perm())
	}
	if got, _ := file.Key(t.Context()); got != key {
		t.Errorf("file key = %q, want the key", got)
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
