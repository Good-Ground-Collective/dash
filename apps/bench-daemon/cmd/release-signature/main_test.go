package main

import (
	"bytes"
	"context"
	"crypto/mldsa"
	"os"
	"path/filepath"
	"testing"
)

func TestReleaseSignatures(t *testing.T) {
	dir := t.TempDir()
	key, err := mldsa.GenerateKey(mldsa.MLDSA65())
	if err != nil {
		t.Fatal(err)
	}
	other, err := mldsa.GenerateKey(mldsa.MLDSA65())
	if err != nil {
		t.Fatal(err)
	}
	write := func(name string, data []byte) string {
		t.Helper()
		path := filepath.Join(dir, name)
		if err := os.WriteFile(path, data, 0600); err != nil {
			t.Fatal(err)
		}
		return path
	}
	private := write("private", key.Bytes())
	public := write("public", key.PublicKey().Bytes())
	wrong := write("wrong", other.PublicKey().Bytes())
	message := write("checksums.txt", []byte("# bench-daemon-v1\nabc  bench-daemon-linux-amd64\n"))
	signature := filepath.Join(dir, "checksums.txt.mldsa65")
	if err := run(context.Background(), []string{"sign", private, message, signature}); err != nil {
		t.Fatal(err)
	}
	if err := run(context.Background(), []string{"verify", public, message, signature}); err != nil {
		t.Fatalf("verify matching signature: %v", err)
	}
	if err := run(context.Background(), []string{"verify", wrong, message, signature}); err == nil {
		t.Error("verify with wrong key succeeded")
	}
	data, err := os.ReadFile(signature)
	if err != nil {
		t.Fatal(err)
	}
	contents, err := os.ReadFile(message)
	if err != nil {
		t.Fatal(err)
	}
	if err := mldsa.Verify(key.PublicKey(), contents, data, &mldsa.Options{Context: "bench-daemon-release"}); err != nil {
		t.Fatalf("verify with protocol context: %v", err)
	}
	if err := mldsa.Verify(key.PublicKey(), contents, data, &mldsa.Options{Context: "another-context"}); err == nil {
		t.Error("verify with wrong context succeeded")
	}
	write("checksums.txt", append(contents, 'x'))
	if err := run(context.Background(), []string{"verify", public, message, signature}); err == nil {
		t.Error("verify tampered checksums succeeded")
	}
	data[0] ^= 1
	write("checksums.txt", contents)
	write("checksums.txt.mldsa65", data)
	if err := run(context.Background(), []string{"verify", public, message, signature}); err == nil {
		t.Error("verify tampered signature succeeded")
	}
}

func TestSigningDoesNotOverwriteInputs(t *testing.T) {
	dir := t.TempDir()
	key, err := mldsa.GenerateKey(mldsa.MLDSA65())
	if err != nil {
		t.Fatal(err)
	}
	seed := filepath.Join(dir, "seed")
	manifest := filepath.Join(dir, "manifest")
	for path, data := range map[string][]byte{seed: key.Bytes(), manifest: []byte("approved checksums\n")} {
		if err := os.WriteFile(path, data, 0600); err != nil {
			t.Fatal(err)
		}
	}
	alias := filepath.Join(dir, "seed-link")
	if err := os.Symlink(seed, alias); err != nil {
		t.Fatal(err)
	}
	hardlink := filepath.Join(dir, "seed-hardlink")
	if err := os.Link(seed, hardlink); err != nil {
		t.Fatal(err)
	}
	for _, output := range []string{seed, manifest, alias, hardlink} {
		t.Run(filepath.Base(output), func(t *testing.T) {
			if err := run(context.Background(), []string{"sign", seed, manifest, output}); err == nil {
				t.Fatal("signing over an input succeeded")
			}
			for path, want := range map[string][]byte{seed: key.Bytes(), manifest: []byte("approved checksums\n")} {
				got, err := os.ReadFile(path)
				if err != nil {
					t.Fatal(err)
				}
				if !bytes.Equal(got, want) {
					t.Errorf("input %s changed", path)
				}
			}
		})
	}
}
