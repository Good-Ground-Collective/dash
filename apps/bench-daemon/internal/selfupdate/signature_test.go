package selfupdate_test

import (
	"bytes"
	"context"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/releasetest"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/selfupdate"
)

func TestUpdateRefusesAReleaseWhoseSignatureDoesNotVerify(t *testing.T) {
	wrongKey := release("bench-daemon-v0.2.0", newBinary)
	wrongKey.SignWith = mustSigner()
	wrongNamespace := release("bench-daemon-v0.2.0", newBinary)
	wrongNamespace.SignatureNamespace = "file"
	tampered := release("bench-daemon-v0.2.0", newBinary)
	tampered.SignedText = "0000  " + asset + "\n"
	garbage := release("bench-daemon-v0.2.0", newBinary)
	garbage.SignatureText = "not a signature"
	unsigned := release("bench-daemon-v0.2.0", newBinary)
	unsigned.SignWith = nil

	tests := []struct {
		name    string
		release releasetest.Release
	}{
		{name: "signed by another key", release: wrongKey},
		{name: "signed for another namespace", release: wrongNamespace},
		{name: "checksums.txt altered after signing", release: tampered},
		{name: "not a signature", release: garbage},
		{name: "no signature", release: unsigned},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			s := newSetup(t, "0.1.0", releasetest.New(t, test.release))

			check, err := s.updater.Update(t.Context())

			if !errors.Is(err, selfupdate.ErrBadSignature) {
				t.Fatalf("Update() error = %v, want %v", err, selfupdate.ErrBadSignature)
			}
			if got := s.binaryContent(t); got != oldBinary {
				t.Errorf("binary = %q, want the old one kept", got)
			}
			if len(s.leftovers(t)) != 0 {
				t.Errorf("files left beside the binary: %v", s.leftovers(t))
			}
			if check.Outcome != selfupdate.OutcomeFailed {
				t.Errorf("Update() outcome = %q, want %q", check.Outcome, selfupdate.OutcomeFailed)
			}
			recorded, _, _ := selfupdate.LastCheck(s.state)
			if recorded.Outcome != selfupdate.OutcomeFailed || !strings.Contains(recorded.Error, "bad release signature") {
				t.Errorf("recorded check = %+v, want the signature failure", recorded)
			}
		})
	}
}

func TestUpdateRefusesAValidlySignedChecksumsCopiedFromAnotherRelease(t *testing.T) {
	older := release("bench-daemon-v0.2.0", newBinary)
	replayed := older
	replayed.Tag = "bench-daemon-v0.9.0"
	replayed.ChecksumsTag = older.Tag
	s := newSetup(t, "0.1.0", releasetest.New(t, replayed))

	check, err := s.updater.Update(t.Context())

	if !errors.Is(err, selfupdate.ErrBadSignature) {
		t.Fatalf("Update() error = %v, want %v", err, selfupdate.ErrBadSignature)
	}
	if !strings.Contains(err.Error(), "update to 0.9.0") {
		t.Errorf("Update() error = %q, want it to name the update", err)
	}
	if got := s.binaryContent(t); got != oldBinary {
		t.Errorf("binary = %q, want the old one kept", got)
	}
	if check.Outcome != selfupdate.OutcomeFailed {
		t.Errorf("Update() outcome = %q, want %q", check.Outcome, selfupdate.OutcomeFailed)
	}
	recorded, _, _ := selfupdate.LastCheck(s.state)
	if recorded.Outcome != selfupdate.OutcomeFailed || !strings.Contains(recorded.Error, "bad release signature") {
		t.Errorf("recorded check = %+v, want the failure", recorded)
	}
}

func TestWatchLogsAValidlySignedChecksumsCopiedFromAnotherRelease(t *testing.T) {
	replayed := release("bench-daemon-v0.9.0", newBinary)
	replayed.ChecksumsTag = "bench-daemon-v0.2.0"
	s := newSetup(t, "0.1.0", releasetest.New(t, replayed))
	s.updater.InitialDelay = time.Millisecond
	s.updater.Interval = 5 * time.Millisecond
	watchCtx, stop := context.WithTimeout(t.Context(), 100*time.Millisecond)
	defer stop()

	s.updater.Watch(watchCtx)

	if out := s.out.String(); !strings.Contains(out, "Update check failed, keeping version 0.1.0") {
		t.Errorf("output = %q, want the refusal logged", out)
	}
}

func TestUpdateRefusesEveryReleaseWithoutAUsablePinnedKey(t *testing.T) {
	keys := map[string]string{
		"empty":            "",
		"the embedded key": selfupdate.PinnedKey(),
		"not base64":       "ssh-ed25519 !!!",
		"another type":     "ssh-rsa AAAA",
	}
	for name, key := range keys {
		t.Run(name, func(t *testing.T) {
			s := newSetup(t, "0.1.0", releasetest.New(t, release("bench-daemon-v0.2.0", newBinary)))
			s.updater.SigningKey = key

			_, err := s.updater.Update(t.Context())

			if !errors.Is(err, selfupdate.ErrBadSignature) {
				t.Fatalf("Update() error = %v, want %v", err, selfupdate.ErrBadSignature)
			}
			if got := s.binaryContent(t); got != oldBinary {
				t.Errorf("binary = %q, want the old one kept", got)
			}
		})
	}
}

func TestWatchLogsAReleaseWhoseSignatureDoesNotVerify(t *testing.T) {
	bad := release("bench-daemon-v0.2.0", newBinary)
	bad.SignWith = mustSigner()
	s := newSetup(t, "0.1.0", releasetest.New(t, bad))
	s.updater.InitialDelay = time.Millisecond
	s.updater.Interval = 5 * time.Millisecond
	watchCtx, stop := context.WithTimeout(t.Context(), 100*time.Millisecond)
	defer stop()

	if s.updater.Watch(watchCtx) {
		t.Error("Watch() = true, want false when the signature never verifies")
	}

	out := s.out.String()
	if !strings.Contains(out, "Update check failed, keeping version 0.1.0") || !strings.Contains(out, "bad release signature") {
		t.Errorf("output = %q, want the refusal logged", out)
	}
	if got := s.binaryContent(t); got != oldBinary {
		t.Errorf("binary = %q, want the old one kept", got)
	}
}

func sshKeygen(t *testing.T) string {
	t.Helper()

	path, err := exec.LookPath("ssh-keygen")
	if err != nil {
		t.Skip("ssh-keygen is not installed")
	}
	return path
}

func TestUpdateAcceptsASignatureMadeByRealSSHKeygen(t *testing.T) {
	keygen := sshKeygen(t)
	dir := t.TempDir()
	key := filepath.Join(dir, "key")
	if out, err := exec.Command(keygen, "-q", "-t", "ed25519", "-N", "", "-C", "test", "-f", key).CombinedOutput(); err != nil {
		t.Fatalf("ssh-keygen -t ed25519: %v\n%s", err, out)
	}
	pub, err := os.ReadFile(key + ".pub")
	if err != nil {
		t.Fatalf("read public key: %v", err)
	}

	unsigned := release("bench-daemon-v0.2.0", newBinary)
	unsigned.SignWith = nil
	if err := os.WriteFile(filepath.Join(dir, "checksums.txt"), []byte(releasetest.ChecksumsText(unsigned)), 0o600); err != nil {
		t.Fatalf("write checksums.txt: %v", err)
	}
	if out, err := exec.Command(keygen, "-Y", "sign", "-f", key, "-n", selfupdate.SignatureNamespace, filepath.Join(dir, "checksums.txt")).CombinedOutput(); err != nil {
		t.Fatalf("ssh-keygen -Y sign: %v\n%s", err, out)
	}
	sig, err := os.ReadFile(filepath.Join(dir, "checksums.txt.sig"))
	if err != nil {
		t.Fatalf("read signature: %v", err)
	}

	signedRelease := unsigned
	signedRelease.SignatureText = string(sig)
	s := newSetup(t, "0.1.0", releasetest.New(t, signedRelease))
	s.updater.SigningKey = strings.TrimSpace(string(pub))

	if _, err := s.updater.Update(t.Context()); err != nil {
		t.Fatalf("Update() with an ssh-keygen signature failed: %v", err)
	}
	if got := s.binaryContent(t); got != newBinary {
		t.Errorf("binary = %q, want %q", got, newBinary)
	}
}

func TestSSHKeygenAcceptsTheTestSignersSignature(t *testing.T) {
	keygen := sshKeygen(t)
	dir := t.TempDir()
	message := []byte("some checksums\n")
	allowed := "bench " + signer.PublicKeyLine() + "\n"
	if err := os.WriteFile(filepath.Join(dir, "allowed"), []byte(allowed), 0o600); err != nil {
		t.Fatalf("write allowed signers: %v", err)
	}
	sig := filepath.Join(dir, "checksums.txt.sig")
	if err := os.WriteFile(sig, []byte(signer.Sign(releasetest.Namespace, message)), 0o600); err != nil {
		t.Fatalf("write signature: %v", err)
	}

	command := exec.Command(keygen, "-Y", "verify", "-f", filepath.Join(dir, "allowed"), "-I", "bench", "-n", releasetest.Namespace, "-s", sig)
	command.Stdin = bytes.NewReader(message)
	if out, err := command.CombinedOutput(); err != nil {
		t.Fatalf("ssh-keygen -Y verify: %v\n%s", err, out)
	}
}

func TestInstallScriptPinsTheSameKeyAsTheDaemon(t *testing.T) {
	script, err := os.ReadFile(filepath.Join("..", "..", "install.sh"))
	if err != nil {
		t.Fatalf("read install.sh: %v", err)
	}

	want := "signing_key='" + selfupdate.PinnedKey() + "'"
	if !strings.Contains(string(script), "\n"+want+"\n") {
		t.Errorf("install.sh has no line %q; its pinned key must match release-signing-key.pub", want)
	}
}
