package systemdcreds_test

import (
	"context"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/keychain"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/systemdcreds"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/systemdcredstest"
)

const key = "dash_bench_SECRET-KEY-VALUE"

func newStore(t *testing.T) (systemdcreds.Store, *systemdcredstest.Runner) {
	t.Helper()
	runner := &systemdcredstest.Runner{}
	dir := filepath.Join(t.TempDir(), "bench-daemon")
	return systemdcreds.Store{Runner: runner, Path: filepath.Join(dir, "bench-api-key.cred")}, runner
}

func TestSaveKeyThenKeyRoundTripsWithoutPlaintextOnDisk(t *testing.T) {
	store, runner := newStore(t)

	if err := store.SaveKey(t.Context(), key); err != nil {
		t.Fatalf("SaveKey() = %v, want nil", err)
	}
	got, err := store.Key(t.Context())
	if err != nil || got != key {
		t.Fatalf("Key() = %q, %v, want the saved key", got, err)
	}

	err = filepath.WalkDir(filepath.Dir(store.Path), func(path string, entry fs.DirEntry, err error) error {
		if err != nil || entry.IsDir() {
			return err
		}
		content, readErr := os.ReadFile(path)
		if readErr == nil && strings.Contains(string(content), key) {
			t.Errorf("%s holds the key in plain text", path)
		}
		return readErr
	})
	if err != nil {
		t.Fatal(err)
	}
	for _, args := range runner.Commands() {
		if strings.Contains(strings.Join(args, " "), key) {
			t.Errorf("systemd-creds was given the key as an argument: %v", args)
		}
		if args[1] != "--user" {
			t.Errorf("systemd-creds %v is not a per-user credential", args)
		}
	}
}

func TestSaveKeyCreatesAPrivateFile(t *testing.T) {
	store, _ := newStore(t)

	if err := store.SaveKey(t.Context(), key); err != nil {
		t.Fatalf("SaveKey() = %v", err)
	}

	info, err := os.Stat(store.Path)
	if err != nil {
		t.Fatal(err)
	}
	if info.Mode().Perm() != 0o600 {
		t.Errorf("credential mode = %v, want 0600", info.Mode().Perm())
	}
}

func TestFailedEncryptionKeepsTheEarlierKey(t *testing.T) {
	store, runner := newStore(t)
	if err := store.SaveKey(t.Context(), key); err != nil {
		t.Fatal(err)
	}
	runner.Err = errors.New("no host key")

	if err := store.SaveKey(t.Context(), "another-key"); err == nil {
		t.Fatal("SaveKey() = nil, want the encryption failure")
	}

	runner.Err = nil
	if got, err := store.Key(t.Context()); err != nil || got != key {
		t.Errorf("Key() = %q, %v, want the earlier key", got, err)
	}
}

func TestKeyAndDeleteKeyWithNoCredentialReturnErrNoKey(t *testing.T) {
	store, _ := newStore(t)

	if _, err := store.Key(t.Context()); !errors.Is(err, keychain.ErrNoKey) {
		t.Errorf("Key() = %v, want keychain.ErrNoKey", err)
	}
	if err := store.DeleteKey(t.Context()); !errors.Is(err, keychain.ErrNoKey) {
		t.Errorf("DeleteKey() = %v, want keychain.ErrNoKey", err)
	}
}

func TestDeleteKeyRemovesTheCredential(t *testing.T) {
	store, _ := newStore(t)
	if err := store.SaveKey(t.Context(), key); err != nil {
		t.Fatal(err)
	}

	if err := store.DeleteKey(t.Context()); err != nil {
		t.Fatalf("DeleteKey() = %v", err)
	}

	if store.Exists() {
		t.Errorf("credential file still exists after DeleteKey()")
	}
}

func TestProbeLeavesNoFileBehind(t *testing.T) {
	store, _ := newStore(t)

	if err := store.SaveProbe(t.Context()); err != nil {
		t.Fatalf("SaveProbe() = %v", err)
	}
	if store.Exists() {
		t.Errorf("SaveProbe() created the credential itself")
	}
	if err := store.DeleteProbe(t.Context()); err != nil {
		t.Fatalf("DeleteProbe() = %v", err)
	}

	entries, err := os.ReadDir(filepath.Dir(store.Path))
	if err != nil || len(entries) != 0 {
		t.Errorf("config dir after probe = %v, %v, want empty", entries, err)
	}
}

func TestProbeFailureIsAnUnavailableErrorWrappingTheCause(t *testing.T) {
	store, runner := newStore(t)
	cause := errors.New("unknown option --user")
	runner.Err = cause

	err := store.SaveProbe(t.Context())

	if _, ok := errors.AsType[*systemdcreds.UnavailableError](err); !ok {
		t.Errorf("SaveProbe() = %v, want an *UnavailableError", err)
	}
	if !errors.Is(err, cause) {
		t.Errorf("SaveProbe() = %v, want it to wrap the cause", err)
	}
	if !strings.Contains(err.Error(), "systemd 256") {
		t.Errorf("SaveProbe() = %q, want it to name systemd 256", err)
	}
}

func TestCancelledContextStopsTheRunnerCall(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	cancel()

	t.Run("exec runner", func(t *testing.T) {
		_, err := systemdcreds.ExecRunner{}.Run(ctx, nil, "encrypt", "--user", "-", "-")
		if !errors.Is(err, context.Canceled) {
			t.Errorf("ExecRunner.Run() = %v, want context.Canceled", err)
		}
	})

	t.Run("store", func(t *testing.T) {
		store, _ := newStore(t)
		if err := store.SaveKey(ctx, key); !errors.Is(err, context.Canceled) {
			t.Errorf("SaveKey() = %v, want context.Canceled", err)
		}
		if store.Exists() {
			t.Errorf("credential file exists after a cancelled SaveKey()")
		}
	})
}
