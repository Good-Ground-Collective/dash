package command_test

import (
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/command"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dashtest"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/keychain"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/keystore"
)

type keyFileBench struct {
	launchdBench
	file keystore.File
}

func newKeyFileBench(t *testing.T) keyFileBench {
	t.Helper()

	b := newLaunchdBench(t, true)
	b.pair(t)
	file := keystore.File{Path: filepath.Join(b.dir, "bench-home", "bench-daemon", "bench-api-key")}
	store := keystore.NewWithKeyFile(b.keys, file)
	b.daemon.Keys = store
	b.daemon.HeadlessKeys = store
	return keyFileBench{launchdBench: b, file: file}
}

func TestInstallHeadlessMovesTheKeyIntoTheKeyFile(t *testing.T) {
	b := newKeyFileBench(t)

	if err := b.daemon.Execute(t.Context(), []string{"install", "--headless"}); err != nil {
		t.Fatalf("Execute(install --headless) failed: %v", err)
	}

	got, err := b.file.Key(t.Context())
	if err != nil {
		t.Fatalf("Key() = %v", err)
	}
	if got != secretKey {
		t.Errorf("key file holds %q, want %q", got, secretKey)
	}
	if b.keys.key != "" {
		t.Errorf("keychain still holds %q, want the item deleted", b.keys.key)
	}
	for path, want := range map[string]os.FileMode{b.file.Path: 0o600, filepath.Dir(b.file.Path): 0o700} {
		info, err := os.Stat(path)
		if err != nil {
			t.Fatalf("Stat(%s) = %v", path, err)
		}
		if got := info.Mode().Perm(); got != want {
			t.Errorf("mode of %s = %v, want %v", path, got, want)
		}
	}
	if strings.Contains(b.out.String(), secretKey) {
		t.Errorf("output shows the key: %q", b.out.String())
	}
}

func TestInstallHeadlessMovesTheKeyBeforeItLoadsTheDaemon(t *testing.T) {
	b := newKeyFileBench(t)
	b.services.Failures["launchctl bootstrap"] = errors.New("exit status 1")

	err := b.daemon.Execute(t.Context(), []string{"install", "--headless"})

	if err == nil {
		t.Fatal("Execute(install --headless) = nil, want the bootstrap failure")
	}
	if !b.file.Exists() {
		t.Error("the key was not in the key file when the daemon failed to load")
	}
}

func TestInstallHeadlessHandsTheKeyFileAndItsNewDirectoriesToTheUser(t *testing.T) {
	b := newKeyFileBench(t)

	if err := b.daemon.Execute(t.Context(), []string{"install", "--headless"}); err != nil {
		t.Fatalf("Execute(install --headless) failed: %v", err)
	}

	for _, want := range []string{b.file.Path, filepath.Dir(b.file.Path), filepath.Dir(filepath.Dir(b.file.Path))} {
		if !slices.Contains(b.chowns.paths(), want) {
			t.Errorf("chowned %q, want %s handed to the user", b.chowns.paths(), want)
		}
	}
	for _, call := range b.chowns.calls {
		if call.uid != 501 {
			t.Errorf("chown %s uid = %d, want 501", call.path, call.uid)
		}
		if call.gid != 20 {
			t.Errorf("chown %s gid = %d, want 20", call.path, call.gid)
		}
	}
}

func TestInstallHeadlessOnALockedKeychainChangesNothing(t *testing.T) {
	b := newKeyFileBench(t)
	writeUnit(t, b.launchAgent.UnitPath())
	b.keys.failReads(errLocked)

	err := b.daemon.Execute(t.Context(), []string{"install", "--headless"})

	if !errors.Is(err, keychain.ErrLocked) {
		t.Fatalf("Execute(install --headless) error = %v, want %v", err, keychain.ErrLocked)
	}
	if got, want := err.Error(), keychain.UnlockCommand; !strings.Contains(got, want) {
		t.Errorf("error = %q, want it to contain %q", got, want)
	}
	if got, want := err.Error(), "`sudo bench-daemon install --headless`"; !strings.Contains(got, want) {
		t.Errorf("error = %q, want it to contain %q", got, want)
	}
	if _, statErr := os.Stat(b.launchDaemon.UnitPath()); statErr == nil {
		t.Error("a refused install wrote the LaunchDaemon plist")
	}
	if _, statErr := os.Stat(filepath.Dir(b.file.Path)); statErr == nil {
		t.Error("a refused install created the key directory")
	}
	if _, statErr := os.Stat(b.launchAgent.UnitPath()); statErr != nil {
		t.Errorf("a refused install removed the LaunchAgent: %v", statErr)
	}
	if b.keys.key != secretKey {
		t.Errorf("keychain holds %q, want the item left in place", b.keys.key)
	}
	if len(b.services.Commands()) != 0 {
		t.Errorf("a refused install ran %q, want no commands", b.services.Commands())
	}
}

func TestInstallHeadlessKeepsTheKeychainItemWhenHandingTheKeyFileToTheUserFails(t *testing.T) {
	b := newKeyFileBench(t)
	b.chowns.err = errors.New("chown: operation not permitted")

	err := b.daemon.Execute(t.Context(), []string{"install", "--headless"})

	if err == nil {
		t.Fatal("Execute(install --headless) = nil, want the chown failure")
	}
	if strings.Contains(err.Error(), secretKey) {
		t.Errorf("error %q shows the key", err)
	}
	if b.keys.key != secretKey {
		t.Errorf("keychain holds %q, want the item left in place", b.keys.key)
	}
	if b.file.Exists() {
		t.Error("the key file was left behind after the hand-over failed")
	}
	if _, statErr := os.Stat(b.launchDaemon.UnitPath()); statErr == nil {
		t.Error("a failed install wrote the LaunchDaemon plist")
	}
}

func TestInstallHeadlessRollsBackTheCopyWhenTheKeychainItemCannotBeDeleted(t *testing.T) {
	b := newKeyFileBench(t)
	b.keys.failDeletes(errors.New("security: item is protected"))

	err := b.daemon.Execute(t.Context(), []string{"install", "--headless"})

	if err == nil {
		t.Fatal("Execute(install --headless) = nil, want the delete failure")
	}
	if !strings.Contains(err.Error(), "`sudo bench-daemon install --headless`") {
		t.Errorf("error = %q, want the install command to run again", err)
	}
	if strings.Contains(err.Error(), secretKey) {
		t.Errorf("error %q shows the key", err)
	}
	if strings.Contains(b.out.String(), secretKey) {
		t.Errorf("output %q shows the key", b.out.String())
	}
	if b.file.Exists() {
		t.Error("the key file was left behind after the keychain delete failed")
	}
	if b.keys.key != secretKey {
		t.Errorf("keychain holds %q, want the item left in place", b.keys.key)
	}
	if _, statErr := os.Stat(b.launchDaemon.UnitPath()); statErr == nil {
		t.Error("a failed install wrote the LaunchDaemon plist")
	}

	b.keys.failDeletes(nil)
	if err := b.daemon.Execute(t.Context(), []string{"install", "--headless"}); err != nil {
		t.Fatalf("second Execute(install --headless) failed: %v", err)
	}
	got, readErr := b.file.Key(t.Context())
	if readErr != nil {
		t.Fatalf("read key file: %v", readErr)
	}
	if got != secretKey {
		t.Errorf("key file holds a different key than the bench key")
	}
	if b.keys.key != "" {
		t.Errorf("keychain holds %q, want the item deleted", b.keys.key)
	}
}

func TestInstallHeadlessWithTheKeyAlreadyInTheFileLeavesTheKeychainAlone(t *testing.T) {
	b := newKeyFileBench(t)
	if err := b.file.SaveKey(t.Context(), secretKey); err != nil {
		t.Fatal(err)
	}
	b.keys.failReads(errLocked)
	reads := b.keys.readCount()

	if err := b.daemon.Execute(t.Context(), []string{"install", "--headless"}); err != nil {
		t.Fatalf("Execute(install --headless) failed: %v", err)
	}

	if got := b.keys.readCount(); got != reads {
		t.Errorf("install read the keychain %d times, want none", got-reads)
	}
	if _, err := os.Stat(b.launchDaemon.UnitPath()); err != nil {
		t.Errorf("install did not write the LaunchDaemon plist: %v", err)
	}
	if !slices.Contains(b.chowns.paths(), b.file.Path) {
		t.Errorf("chowned %q, want the key file handed to the user again", b.chowns.paths())
	}
}

func TestInstallHeadlessWithNoKeyAnywhereIsNotPaired(t *testing.T) {
	b := newKeyFileBench(t)
	b.keys.key = ""

	err := b.daemon.Execute(t.Context(), []string{"install", "--headless"})

	if !errors.Is(err, command.ErrNotPaired) {
		t.Errorf("Execute(install --headless) error = %v, want %v", err, command.ErrNotPaired)
	}
	if _, statErr := os.Stat(b.launchDaemon.UnitPath()); statErr == nil {
		t.Error("an install with no key wrote the LaunchDaemon plist")
	}
}

func TestInstallHeadlessDryRunMovesNothing(t *testing.T) {
	b := newKeyFileBench(t)

	if err := b.daemon.Execute(t.Context(), []string{"install", "--headless", "--dry-run"}); err != nil {
		t.Fatalf("Execute(install --headless --dry-run) failed: %v", err)
	}

	if b.file.Exists() {
		t.Error("key file exists, want nothing moved")
	}
	if b.keys.key != secretKey {
		t.Errorf("keychain key = %q, want %q", b.keys.key, secretKey)
	}
	if !strings.Contains(b.out.String(), b.file.Path) {
		t.Errorf("output = %q, want it to name %s", b.out.String(), b.file.Path)
	}
}

func TestInstallWithoutHeadlessLeavesTheKeyInTheKeychain(t *testing.T) {
	b := newKeyFileBench(t)

	if err := b.daemon.Execute(t.Context(), []string{"install"}); err != nil {
		t.Fatalf("Execute(install) failed: %v", err)
	}

	if b.file.Exists() {
		t.Error("key file exists, want the keychain untouched")
	}
	if b.keys.key != secretKey {
		t.Errorf("keychain key = %q, want %q", b.keys.key, secretKey)
	}
}

func TestPairOnAHeadlessInstallWritesTheKeyFile(t *testing.T) {
	server := newServer(t, dashtest.Options{})
	b := newKeyFileBench(t)
	b.keys.key = ""
	writeUnit(t, b.launchDaemon.UnitPath())

	if err := b.daemon.Pair(t.Context(), server.URL); err != nil {
		t.Fatalf("Pair() failed: %v", err)
	}

	got, err := b.file.Key(t.Context())
	if err != nil {
		t.Fatalf("Key() = %v", err)
	}
	if got != secretKey {
		t.Errorf("key file holds %q, want %q", got, secretKey)
	}
	if b.keys.key != "" {
		t.Errorf("keychain holds %q, want none", b.keys.key)
	}
	if !strings.Contains(b.out.String(), "The key is in "+b.file.Path) {
		t.Errorf("Pair() output = %q, want it to name %s", b.out.String(), b.file.Path)
	}
}

func TestStatusAndUnpairUseTheKeyFile(t *testing.T) {
	b := newKeyFileBench(t)
	b.keys.key = ""
	if err := b.file.SaveKey(t.Context(), secretKey); err != nil {
		t.Fatal(err)
	}

	_ = b.daemon.Status(t.Context())
	if !strings.Contains(b.out.String(), "The key is in "+b.file.Path) {
		t.Errorf("Status() output = %q, want it to name %s", b.out.String(), b.file.Path)
	}

	if err := b.daemon.Unpair(t.Context()); err != nil {
		t.Fatalf("Unpair() failed: %v", err)
	}
	if b.file.Exists() {
		t.Error("Unpair() left the key file")
	}
}
