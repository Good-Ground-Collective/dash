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
	if got, want := fileInfo.Mode().Perm(), os.FileMode(0o600); got != want {
		t.Errorf("file mode = %v, want %v", got, want)
	}
	if got, want := directoryInfo.Mode().Perm(), os.FileMode(0o700); got != want {
		t.Errorf("directory mode = %v, want %v", got, want)
	}
	got, err := file.Key(t.Context())
	if err != nil {
		t.Fatalf("Key() = %v", err)
	}
	if got != key {
		t.Errorf("Key() = %q, want %q", got, key)
	}
	entries, err := os.ReadDir(filepath.Dir(file.Path))
	if err != nil {
		t.Fatalf("ReadDir() = %v", err)
	}
	if len(entries) != 1 {
		t.Errorf("directory holds %v, want only the key file", entries)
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

	if keys.key != key {
		t.Errorf("keychain key = %q, want %q", keys.key, key)
	}
	if file.Exists() {
		t.Error("key file exists, want the keychain only")
	}
}

func TestStoreReadsFromTheFileWheneverItExists(t *testing.T) {
	store, keys, file := newKeyFileStore(t)
	keys.key = "stale-keychain-key"
	if err := file.SaveKey(t.Context(), key); err != nil {
		t.Fatal(err)
	}

	got, err := store.Key(t.Context())

	if err != nil {
		t.Fatalf("Key() = %v", err)
	}
	if got != key {
		t.Errorf("Key() = %q, want %q", got, key)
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

	if got := readFileKey(t, file); got != key {
		t.Errorf("file key = %q, want %q", got, key)
	}
	if keys.key != "" {
		t.Errorf("keychain key = %q, want none", keys.key)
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
	if err != nil {
		t.Fatalf("ReadFile(%s) = %v", sentinel, err)
	}
	info, err := os.Stat(sentinel)
	if err != nil {
		t.Fatalf("Stat(%s) = %v", sentinel, err)
	}
	if string(content) != "untouched" {
		t.Errorf("sentinel content = %q, want %q", content, "untouched")
	}
	if got := info.Mode().Perm(); got != 0o644 {
		t.Errorf("sentinel mode = %v, want %v", got, os.FileMode(0o644))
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
