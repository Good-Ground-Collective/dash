package selfupdate

import (
	"crypto/mldsa"
	"crypto/rand"
	"errors"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/releasetest"
)

func TestVerifyMLDSA65ReleaseAsset(t *testing.T) {
	key, err := mldsa.GenerateKey(mldsa.MLDSA65())
	if err != nil {
		t.Fatal(err)
	}
	other, err := mldsa.GenerateKey(mldsa.MLDSA65())
	if err != nil {
		t.Fatal(err)
	}
	fixture := releasetest.Release{Tag: "bench-daemon-v0.2.0"}
	manifest := []byte(releasetest.ChecksumsText(fixture))
	signature, err := key.Sign(rand.Reader, manifest, &mldsa.Options{Context: "bench-daemon-release"})
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		name      string
		signature []byte
		key       []byte
		wantErr   error
	}{
		{"valid", signature, key.PublicKey().Bytes(), nil},
		{"missing signature", nil, key.PublicKey().Bytes(), ErrBadSignature},
		{"wrong trusted key", signature, other.PublicKey().Bytes(), ErrBadSignature},
		{"empty configured key", signature, []byte{}, ErrBadSignature},
	} {
		t.Run(tc.name, func(t *testing.T) {
			release := fixture
			release.MLDSASignature = tc.signature
			server := releasetest.New(t, release)
			updater := Updater{APIURL: server.URL, Repo: releasetest.Repo}
			latest, err := updater.latestRelease(t.Context())
			if err != nil {
				t.Fatal(err)
			}
			if err := updater.verifyMLDSA65(t.Context(), latest, manifest, tc.key); !errors.Is(err, tc.wantErr) {
				t.Errorf("verifyMLDSA65: got %v, want %v", err, tc.wantErr)
			}
		})
	}
}
