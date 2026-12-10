package keystore_test

import (
	"context"
	"errors"
	"path/filepath"
	"strings"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/keychain"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/keystore"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/systemdcreds"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/systemdcredstest"
)

const key = "dash_bench_SECRET-KEY-VALUE"

type fakeKeychain struct {
	key       string
	probeErr  error
	readErr   error
	deleteErr error
	reads     int
	deletes   int
}

func (f *fakeKeychain) SaveProbe(context.Context) error   { return f.probeErr }
func (f *fakeKeychain) DeleteProbe(context.Context) error { return nil }
func (f *fakeKeychain) Location() string                  { return "in the fake keychain" }

func (f *fakeKeychain) Key(context.Context) (string, error) {
	f.reads++
	if f.readErr != nil {
		return "", f.readErr
	}
	if f.key == "" {
		return "", keychain.ErrNoKey
	}
	return f.key, nil
}

func (f *fakeKeychain) SaveKey(_ context.Context, key string) error {
	f.key = key
	return nil
}

func (f *fakeKeychain) DeleteKey(context.Context) error {
	f.deletes++
	if f.deleteErr != nil {
		return f.deleteErr
	}
	if f.key == "" {
		return keychain.ErrNoKey
	}
	f.key = ""
	return nil
}

func newStores(t *testing.T) (*keystore.Store, *fakeKeychain, systemdcreds.Store, *systemdcredstest.Runner) {
	t.Helper()
	runner := &systemdcredstest.Runner{}
	creds := systemdcreds.Store{Runner: runner, Path: filepath.Join(t.TempDir(), "bench-api-key.cred")}
	keys := &fakeKeychain{}
	return keystore.New(keys, creds), keys, creds, runner
}

func pair(t *testing.T, store *keystore.Store, key string) {
	t.Helper()
	if err := store.SaveProbe(t.Context()); err != nil {
		t.Fatalf("SaveProbe() = %v", err)
	}
	if err := store.DeleteProbe(t.Context()); err != nil {
		t.Fatalf("DeleteProbe() = %v", err)
	}
	if err := store.SaveKey(t.Context(), key); err != nil {
		t.Fatalf("SaveKey() = %v", err)
	}
}

func TestKeychainIsPreferredWhenItWorks(t *testing.T) {
	store, keys, creds, runner := newStores(t)

	pair(t, store, key)

	if keys.key != key || creds.Exists() || len(runner.Commands()) != 0 {
		t.Errorf("key in keychain = %q, credential exists = %v, systemd-creds calls = %v; want keychain only", keys.key, creds.Exists(), runner.Commands())
	}
	if got := store.Location(); got != "in the fake keychain" {
		t.Errorf("Location() = %q, want the keychain", got)
	}
}

func TestFallsBackToSystemdCredsWhenTheKeychainIsUnavailable(t *testing.T) {
	store, keys, creds, _ := newStores(t)
	keys.probeErr = errors.New("no session bus")

	pair(t, store, key)

	if !creds.Exists() || keys.key != "" {
		t.Errorf("credential exists = %v, keychain key = %q; want the credential only", creds.Exists(), keys.key)
	}
	got, err := store.Key(t.Context())
	if err != nil || got != key {
		t.Errorf("Key() = %q, %v, want the key", got, err)
	}
	if !strings.Contains(store.Location(), "systemd-creds") {
		t.Errorf("Location() = %q, want it to name systemd-creds", store.Location())
	}
}

func TestPairingViaOneStoreClearsTheKeyInTheOther(t *testing.T) {
	store, keys, creds, _ := newStores(t)
	keys.probeErr = errors.New("no session bus")
	pair(t, store, "old-key")
	keys.probeErr = nil

	pair(t, store, key)

	if creds.Exists() || keys.key != key {
		t.Errorf("credential exists = %v, keychain key = %q; want the keychain only", creds.Exists(), keys.key)
	}
	if got, err := store.Key(t.Context()); err != nil || got != key {
		t.Errorf("Key() = %q, %v, want the new key", got, err)
	}
}

func TestDeleteKeyRemovesFromTheStoreThatHoldsIt(t *testing.T) {
	store, keys, creds, _ := newStores(t)
	keys.probeErr = errors.New("no session bus")
	pair(t, store, key)

	if err := store.DeleteKey(t.Context()); err != nil {
		t.Fatalf("DeleteKey() = %v", err)
	}

	if creds.Exists() {
		t.Errorf("credential still exists after DeleteKey()")
	}
	if err := store.DeleteKey(t.Context()); !errors.Is(err, keychain.ErrNoKey) {
		t.Errorf("second DeleteKey() = %v, want keychain.ErrNoKey", err)
	}
}

func TestRefusesNamingBothStoresWhenNeitherWorks(t *testing.T) {
	store, keys, _, runner := newStores(t)
	keys.probeErr = errors.New("dbus: no session bus")
	runner.Err = errors.New("unknown option --user")

	err := store.SaveProbe(t.Context())

	if _, ok := errors.AsType[*keystore.UnavailableError](err); !ok {
		t.Fatalf("SaveProbe() = %v, want an *keystore.UnavailableError", err)
	}
	for _, want := range []string{"gnome-keyring", "systemd-creds", "systemd 256", "dbus: no session bus", "unknown option --user"} {
		if !strings.Contains(err.Error(), want) {
			t.Errorf("error = %q, want it to contain %q", err, want)
		}
	}
	if strings.Contains(err.Error(), "issues/329") {
		t.Errorf("error = %q, want no pointer to the follow-up issue", err)
	}
}

func TestWithoutSystemdCredsTheKeychainErrorIsReturnedAsIs(t *testing.T) {
	keys := &fakeKeychain{probeErr: errors.New("keychain is locked")}
	store := keystore.New(keys, nil)

	err := store.SaveProbe(t.Context())

	if !errors.Is(err, keys.probeErr) {
		t.Errorf("SaveProbe() = %v, want the keychain's own error", err)
	}
}
