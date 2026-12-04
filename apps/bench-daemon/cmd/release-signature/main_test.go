package main

import (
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
	if err := run([]string{"sign", private, message, signature}); err != nil {
		t.Fatal(err)
	}
	if err := run([]string{"verify", public, message, signature}); err != nil {
		t.Fatalf("verify matching signature: %v", err)
	}
	if err := run([]string{"verify", wrong, message, signature}); err == nil {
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
	if err := mldsa.Verify(key.PublicKey(), contents, data, &mldsa.Options{Context: "another-context"}); err == nil {
		t.Error("verify with wrong context succeeded")
	}
	write("checksums.txt", append(contents, 'x'))
	if err := run([]string{"verify", public, message, signature}); err == nil {
		t.Error("verify tampered checksums succeeded")
	}
	data[0] ^= 1
	write("checksums.txt", contents)
	write("checksums.txt.mldsa65", data)
	if err := run([]string{"verify", public, message, signature}); err == nil {
		t.Error("verify tampered signature succeeded")
	}
}
