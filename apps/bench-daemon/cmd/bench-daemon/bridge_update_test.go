package main

import (
	"bytes"
	"crypto/mldsa"
	"crypto/rand"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/releasetest"
)

// Build the real CLI with a disposable release source and both public keys.
// Go's overlay applies only to these builds. Neither release source nor key
// has a runtime override in an installed daemon.
func buildBridgeCandidate(t *testing.T, apiURL, sshKey string, mldsaKey []byte, version string) []byte {
	t.Helper()
	dir := t.TempDir()
	original, err := filepath.Abs("../../internal/selfupdate/release_source.go")
	if err != nil {
		t.Fatal(err)
	}
	source := filepath.Join(dir, "source.go")
	code := fmt.Sprintf("package selfupdate\nconst DefaultRepo = %q\nconst DefaultAPIURL = %q\nvar pinnedKey = %q\nvar pinnedMLDSA65Key = []byte(%q)\n",
		releasetest.Repo, apiURL, sshKey, string(mldsaKey))
	if err := os.WriteFile(source, []byte(code), 0600); err != nil {
		t.Fatal(err)
	}
	overlay := filepath.Join(dir, "overlay.json")
	data, err := json.Marshal(map[string]map[string]string{"Replace": {original: source}})
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(overlay, data, 0600); err != nil {
		t.Fatal(err)
	}
	binary := filepath.Join(dir, "bench-daemon")
	cmd := exec.CommandContext(t.Context(), "go", "build", "-overlay", overlay, "-ldflags", "-X main.version="+version, "-o", binary, ".")
	if out, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("build bench %s: %v\n%s", version, err, out)
	}
	content, err := os.ReadFile(binary)
	if err != nil {
		t.Fatal(err)
	}
	return content
}

func TestInstalledBridgeRequiresBothManifestSignatures(t *testing.T) {
	sshKey, err := releasetest.NewSigner()
	if err != nil {
		t.Fatal(err)
	}
	key, err := mldsa.GenerateKey(mldsa.MLDSA65())
	if err != nil {
		t.Fatal(err)
	}
	otherKey, err := mldsa.GenerateKey(mldsa.MLDSA65())
	if err != nil {
		t.Fatal(err)
	}

	var active atomic.Pointer[releasetest.Server]
	api := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, active.Load().URL+r.URL.RequestURI(), http.StatusTemporaryRedirect)
	}))
	t.Cleanup(api.Close)
	installed := buildBridgeCandidate(t, api.URL, sshKey.PublicKeyLine(), key.PublicKey().Bytes(), "1.0.0")
	successor := buildBridgeCandidate(t, api.URL, sshKey.PublicKeyLine(), key.PublicKey().Bytes(), "2.0.0")
	release := releasetest.Release{
		Tag:      "bench-daemon-v2.0.0",
		Binaries: map[string]string{"bench-daemon-" + runtime.GOOS + "-" + runtime.GOARCH: string(successor)},
		SignWith: sshKey,
	}
	manifest := releasetest.ChecksumsText(release)
	sign := func(signer *mldsa.PrivateKey, text, context string) []byte {
		t.Helper()
		signature, err := signer.Sign(rand.Reader, []byte(text), &mldsa.Options{Context: context})
		if err != nil {
			t.Fatal(err)
		}
		return signature
	}
	const protocol = "bench-daemon-release"
	valid := sign(key, manifest, protocol)
	tampered := bytes.Clone(valid)
	tampered[len(tampered)-1] ^= 1
	for _, tc := range []struct {
		name       string
		signature  []byte
		ssh        *releasetest.Signer
		wantUpdate bool
	}{
		{"both valid", valid, sshKey, true},
		{"ML-DSA asset removed", nil, sshKey, false},
		{"empty ML-DSA asset", []byte{}, sshKey, false},
		{"malformed ML-DSA signature", []byte("unusable"), sshKey, false},
		{"modified ML-DSA signature", tampered, sshKey, false},
		{"oversized ML-DSA signature", append(bytes.Clone(valid), 0), sshKey, false},
		{"untrusted ML-DSA signer", sign(otherKey, manifest, protocol), sshKey, false},
		{"different signed bytes", sign(key, manifest+"\n", protocol), sshKey, false},
		{"different signing context", sign(key, manifest, "other"), sshKey, false},
		{"SSH signature removed", valid, nil, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			fixture := release
			fixture.MLDSASignature, fixture.SignWith = tc.signature, tc.ssh
			active.Store(releasetest.New(t, fixture))

			dir := t.TempDir()
			binary := filepath.Join(dir, "bench-daemon")
			if err := os.WriteFile(binary, installed, 0755); err != nil {
				t.Fatal(err)
			}
			update := func(args ...string) ([]byte, error) {
				cmd := exec.CommandContext(t.Context(), binary, args...)
				cmd.Env = append(os.Environ(), "DASH_STATE_DIR="+dir, "XDG_STATE_HOME="+dir, "XDG_CONFIG_HOME="+dir)
				return cmd.CombinedOutput()
			}
			out, err := update("update")
			expected := installed
			if tc.wantUpdate {
				if err != nil {
					t.Fatalf("update: %v\n%s", err, out)
				}
				expected = successor
			} else if err == nil || !strings.Contains(string(out), "bad release signature") {
				t.Fatalf("expected a signature refusal, got %v\n%s", err, out)
			}
			content, err := os.ReadFile(binary)
			if err != nil || !bytes.Equal(content, expected) {
				t.Fatalf("unexpected executable after update (read error: %v)", err)
			}
			out, err = update("update", "--check")
			want := "this is 1.0.0"
			if tc.wantUpdate {
				want = "2.0.0 is the latest release"
			}
			if err != nil || !strings.Contains(string(out), want) {
				t.Fatalf("restart: %v\n%s", err, out)
			}
		})
	}
}
