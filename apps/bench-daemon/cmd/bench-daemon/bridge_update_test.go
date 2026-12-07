package main

import (
	"bytes"
	"crypto/mldsa"
	"crypto/rand"
	"crypto/sha256"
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

// buildBridgeCandidate builds the CLI at version with both disposable public
// keys and the test release source pinned, and returns its executable bytes.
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
	if testing.Short() {
		t.Skip("builds two daemon binaries")
	}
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
					t.Fatalf("update: got error %v and output %q, want success", err, out)
				}
				expected = successor
			} else if err == nil || !strings.Contains(string(out), "bad release signature") {
				t.Fatalf("update: got error %v and output %q, want a signature refusal", err, out)
			}

			content, err := os.ReadFile(binary)
			if err != nil {
				t.Fatalf("read installed executable: %v", err)
			}
			if !bytes.Equal(content, expected) {
				t.Fatalf("installed executable SHA-256: got %x, want %x", sha256.Sum256(content), sha256.Sum256(expected))
			}

			out, err = update("update", "--check")
			want := "this is 1.0.0"
			if tc.wantUpdate {
				want = "2.0.0 is the latest release"
			}
			if err != nil || !strings.Contains(string(out), want) {
				t.Fatalf("restart: got error %v and output %q, want success and output containing %q", err, out, want)
			}
			if tc.wantUpdate {
				if err := os.WriteFile(binary, installed, 0755); err != nil {
					t.Fatal(err)
				}
				older := releasetest.Release{Tag: "bench-daemon-v1.5.0", Binaries: map[string]string{"bench-daemon-" + runtime.GOOS + "-" + runtime.GOARCH: string(successor)}, SignWith: sshKey}
				older.MLDSASignature = sign(key, releasetest.ChecksumsText(older), protocol)
				active.Store(releasetest.New(t, older))
				out, err = update("update")
				if err == nil || !strings.Contains(string(out), "below installed version floor") {
					t.Fatalf("rollback update: got error %v and output %q, want version floor refusal", err, out)
				}
				content, err = os.ReadFile(binary)
				if err != nil || !bytes.Equal(content, installed) {
					t.Fatalf("rollback update changed executable: %v", err)
				}
			}
		})
	}
}
