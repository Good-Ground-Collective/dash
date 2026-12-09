package keychain

import (
	"context"
	"encoding/base64"
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"github.com/google/go-cmp/cmp"
)

type securityCall struct {
	Args  []string
	Stdin string
}

type fakeSecurity struct {
	calls  []securityCall
	output string
	err    error
}

func (f *fakeSecurity) Run(_ context.Context, args []string, stdin string) ([]byte, error) {
	f.calls = append(f.calls, securityCall{Args: args, Stdin: stdin})
	return []byte(f.output), f.err
}

func newMacKeychain(t *testing.T, withLogin bool, fake *fakeSecurity) (Keychain, string) {
	t.Helper()
	home := t.TempDir()
	login := filepath.Join(home, "Library", "Keychains", "login.keychain-db")
	if withLogin {
		if err := os.MkdirAll(filepath.Dir(login), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(login, nil, 0o600); err != nil {
			t.Fatal(err)
		}
	}

	return Keychain{goos: "darwin", mac: macKeychain{runner: fake, home: home}}, login
}

func TestMacKeyNamesTheLoginKeychainByPath(t *testing.T) {
	fake := &fakeSecurity{output: "go-keyring-base64:" + base64.StdEncoding.EncodeToString([]byte("secret-key")) + "\n"}
	k, login := newMacKeychain(t, true, fake)

	got, err := k.Key(t.Context())
	if err != nil {
		t.Fatalf("Key() = %v, want nil", err)
	}
	if got != "secret-key" {
		t.Errorf("Key() = %q, want the decoded key", got)
	}
	want := []securityCall{{Args: []string{"find-generic-password", "-s", Service, "-a", keyAccount, "-w", login}}}
	if diff := cmp.Diff(want, fake.calls); diff != "" {
		t.Errorf("security calls mismatch (-want +got):\n%s", diff)
	}
}

func TestMacKeyDecodesHexAndPlainValues(t *testing.T) {
	for name, output := range map[string]string{
		"hex":   "go-keyring-encoded:6162\n",
		"plain": "ab\n",
	} {
		t.Run(name, func(t *testing.T) {
			k, _ := newMacKeychain(t, true, &fakeSecurity{output: output})

			got, err := k.Key(t.Context())
			if err != nil || got != "ab" {
				t.Errorf("Key() with %q = %q, %v, want ab", output, got, err)
			}
		})
	}
}

func TestMacFallsBackToTheDefaultSearchListWithoutALoginKeychainFile(t *testing.T) {
	fake := &fakeSecurity{output: "plain"}
	k, _ := newMacKeychain(t, false, fake)

	if _, err := k.Key(t.Context()); err != nil {
		t.Fatalf("Key() = %v, want nil", err)
	}
	want := []string{"find-generic-password", "-s", Service, "-a", keyAccount, "-w"}
	if diff := cmp.Diff(want, fake.calls[0].Args); diff != "" {
		t.Errorf("find args mismatch (-want +got):\n%s", diff)
	}
	if got := k.Location(); got != "in the default keychain search list" {
		t.Errorf("Location() = %q, want the default search list", got)
	}
}

func TestMacLocationNamesTheLoginKeychain(t *testing.T) {
	k, login := newMacKeychain(t, true, &fakeSecurity{})

	if got, want := k.Location(), "in the login keychain ("+login+")"; got != want {
		t.Errorf("Location() = %q, want %q", got, want)
	}
}

func TestMacSaveKeepsTheKeyOutOfArgv(t *testing.T) {
	fake := &fakeSecurity{}
	k, login := newMacKeychain(t, true, fake)

	if err := k.SaveKey(t.Context(), "secret-key"); err != nil {
		t.Fatalf("SaveKey() = %v, want nil", err)
	}
	encoded := base64Prefix + base64.StdEncoding.EncodeToString([]byte("secret-key"))
	want := []securityCall{{
		Args:  []string{"-i"},
		Stdin: "add-generic-password -U -s 'dash-bench-daemon' -a 'bench-api-key' -w '" + encoded + "' '" + login + "'\n",
	}}
	if diff := cmp.Diff(want, fake.calls); diff != "" {
		t.Errorf("security calls mismatch (-want +got):\n%s", diff)
	}
	if strings.Contains(strings.Join(fake.calls[0].Args, " "), "secret-key") {
		t.Error("SaveKey() put the key in argv")
	}
}

func TestMacDeleteUsesTheSameKeychain(t *testing.T) {
	fake := &fakeSecurity{}
	k, login := newMacKeychain(t, true, fake)

	if err := k.DeleteKey(t.Context()); err != nil {
		t.Fatalf("DeleteKey() = %v, want nil", err)
	}
	want := []securityCall{{Args: []string{"delete-generic-password", "-s", Service, "-a", keyAccount, login}}}
	if diff := cmp.Diff(want, fake.calls); diff != "" {
		t.Errorf("security calls mismatch (-want +got):\n%s", diff)
	}
}

func TestMacMapsExitCodes(t *testing.T) {
	tests := []struct {
		name       string
		exit       int
		wantKey    error
		wantDelete error
		wantSave   error
	}{
		{"not found", 44, ErrNoKey, ErrNoKey, ErrNoKey},
		{"locked", 36, ErrLocked, ErrLocked, ErrLocked},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			k, _ := newMacKeychain(t, true, &fakeSecurity{err: exitStatus(tt.exit)})

			if _, err := k.Key(t.Context()); !errors.Is(err, tt.wantKey) {
				t.Errorf("Key() with exit %d = %v, want %v", tt.exit, err, tt.wantKey)
			}
			if err := k.DeleteKey(t.Context()); !errors.Is(err, tt.wantDelete) {
				t.Errorf("DeleteKey() with exit %d = %v, want %v", tt.exit, err, tt.wantDelete)
			}
			if err := k.SaveKey(t.Context(), "secret-key"); !errors.Is(err, tt.wantSave) {
				t.Errorf("SaveKey() with exit %d = %v, want %v", tt.exit, err, tt.wantSave)
			}
		})
	}
}

func TestMacSaveFallsBackToTheDefaultSearchList(t *testing.T) {
	fake := &fakeSecurity{}
	k, _ := newMacKeychain(t, false, fake)

	if err := k.SaveKey(t.Context(), "secret-key"); err != nil {
		t.Fatalf("SaveKey() = %v, want nil", err)
	}
	encoded := base64Prefix + base64.StdEncoding.EncodeToString([]byte("secret-key"))
	want := []securityCall{{
		Args:  []string{"-i"},
		Stdin: "add-generic-password -U -s 'dash-bench-daemon' -a 'bench-api-key' -w '" + encoded + "'\n",
	}}
	if diff := cmp.Diff(want, fake.calls); diff != "" {
		t.Errorf("security calls mismatch (-want +got):\n%s", diff)
	}
}

func TestQuoteEscapesSingleQuotes(t *testing.T) {
	if got, want := quote("/Users/o'neil/login"), `'/Users/o'\''neil/login'`; got != want {
		t.Errorf("quote() = %s, want %s", got, want)
	}
}

func TestNewNamesTheLoginKeychainUnderHome(t *testing.T) {
	_, login := newMacKeychain(t, true, &fakeSecurity{})
	home := filepath.Dir(filepath.Dir(filepath.Dir(login)))
	k := New(home)
	k.goos = "darwin"

	if got, want := k.Location(), "in the login keychain ("+login+")"; got != want {
		t.Errorf("Location() = %q, want %q", got, want)
	}
}

func TestZeroKeychainUsesTheRunningOS(t *testing.T) {
	if got, want := (Keychain{}).onMac(), runtime.GOOS == "darwin"; got != want {
		t.Errorf("Keychain{}.onMac() = %v, want %v", got, want)
	}
}

func TestMacOtherFailuresAreNeitherLockedNorMissing(t *testing.T) {
	k, _ := newMacKeychain(t, true, &fakeSecurity{err: exitStatus(51)})

	_, err := k.Key(t.Context())

	if err == nil || errors.Is(err, ErrLocked) || errors.Is(err, ErrNoKey) {
		t.Errorf("Key() with exit 51 = %v, want a plain read failure", err)
	}
}

func TestMacProbeFailuresAreUnavailableErrors(t *testing.T) {
	k, _ := newMacKeychain(t, true, &fakeSecurity{err: exitStatus(36)})

	var unavailable *UnavailableError
	if err := k.SaveProbe(t.Context()); !errors.As(err, &unavailable) {
		t.Errorf("SaveProbe() = %v, want an *UnavailableError", err)
	}
}
