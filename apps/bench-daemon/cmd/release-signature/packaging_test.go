package main

import (
	"bytes"
	"context"
	"crypto/mldsa"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

func TestReleasePackagingProtectsInputs(t *testing.T) {
	root := t.TempDir()
	app := filepath.Join(root, "apps", "bench-daemon")
	standards := filepath.Join(root, "packages", "standards", "go")
	for _, dir := range []string{"bin", "cmd", "internal"} {
		if err := os.CopyFS(filepath.Join(app, dir), os.DirFS(filepath.Join("../..", dir))); err != nil {
			t.Fatal(err)
		}
	}
	for _, name := range []string{"go.mod", "go.sum", "install.sh"} {
		data, err := os.ReadFile(filepath.Join("../..", name))
		if err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(app, name), data, 0644); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.CopyFS(standards, os.DirFS("../../../../packages/standards/go")); err != nil {
		t.Fatal(err)
	}
	sshKey := filepath.Join(root, "ssh-key")
	cmd := exec.CommandContext(context.Background(), "ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-f", sshKey)
	if output, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("generate SSH key: %v: %s", err, output)
	}
	sshPublic, err := os.ReadFile(sshKey + ".pub")
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(app, "internal/selfupdate/release-signing-key.pub"), sshPublic, 0644); err != nil {
		t.Fatal(err)
	}
	key, err := mldsa.GenerateKey(mldsa.MLDSA65())
	if err != nil {
		t.Fatal(err)
	}
	write := func(path string, data []byte) {
		t.Helper()
		if err := os.WriteFile(path, data, 0600); err != nil {
			t.Fatal(err)
		}
	}
	runnerFixture := filepath.Join(root, "runner-fixture.mjs")
	write(runnerFixture, []byte("process.exit(0);\n"))
	seed := filepath.Join(root, "seed")
	public := filepath.Join(root, "public")
	signature := filepath.Join(root, "signature")
	write(seed, key.Bytes())
	write(public, key.PublicKey().Bytes())
	build := func(version string, env ...string) error {
		t.Helper()
		cmd := exec.CommandContext(context.Background(), "bash", "bin/build-release", version)
		cmd.Dir = app
		for _, value := range os.Environ() {
			if !strings.HasPrefix(value, "BENCH_DAEMON_SIGNING_KEY_FILE=") && !strings.HasPrefix(value, "BENCH_DAEMON_MLDSA_") {
				cmd.Env = append(cmd.Env, value)
			}
		}
		cmd.Env = append(cmd.Env, "BENCH_RUNNER_BUNDLE="+runnerFixture)
		cmd.Env = append(cmd.Env, env...)
		output, err := cmd.CombinedOutput()
		if err != nil {
			t.Logf("build release: %s", output)
		}
		return err
	}
	failingTools := filepath.Join(root, "failing-tools")
	sentinelHome := filepath.Join(app, "sentinel-home")
	for _, dir := range []string{failingTools, sentinelHome} {
		if err := os.MkdirAll(dir, 0755); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.WriteFile(filepath.Join(failingTools, "mktemp"), []byte("#!/bin/sh\nexit 1\n"), 0755); err != nil {
		t.Fatal(err)
	}
	sentinel := filepath.Join(sentinelHome, "keep")
	write(sentinel, []byte("keep"))
	if err := build("1.2.3", "PATH="+failingTools+string(os.PathListSeparator)+os.Getenv("PATH"), "HOME="+sentinelHome, "TMPDIR="+root); err == nil {
		t.Fatal("build succeeded when scratch allocation failed")
	}
	gotSentinel, err := os.ReadFile(sentinel)
	if err != nil || string(gotSentinel) != "keep" {
		t.Fatalf("scratch allocation failure damaged sentinel: %v", err)
	}
	missingBundle := exec.CommandContext(context.Background(), "bash", "bin/build-release", "1.2.3")
	missingBundle.Dir = app
	missingBundle.Env = append(os.Environ(), "BENCH_RUNNER_BUNDLE=")
	output, err := missingBundle.CombinedOutput()
	if err == nil || !strings.Contains(string(output), "BENCH_RUNNER_BUNDLE is not set") {
		t.Fatalf("build without a runner bundle: err = %v, output = %s, want a failure naming BENCH_RUNNER_BUNDLE", err, output)
	}
	sshBytes, err := os.ReadFile(sshKey)
	if err != nil {
		t.Fatal(err)
	}
	write(filepath.Join(app, "key"), sshBytes)
	otherKey := filepath.Join(root, "apps", "key")
	cmd = exec.CommandContext(context.Background(), "ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-f", otherKey)
	if output, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("generate conflicting SSH key: %v: %s", err, output)
	}
	for _, state := range []string{"fresh", "existing"} {
		if err := build("1.2.3", "BENCH_DAEMON_SIGNING_KEY_FILE=../key"); err != nil {
			t.Fatalf("%s dist with relative SSH key: %v", state, err)
		}
	}
	dist := filepath.Join(app, "dist")
	manifest := filepath.Join(dist, "checksums.txt")
	if err := run(context.Background(), []string{"sign", seed, manifest, signature}); err != nil {
		t.Fatal(err)
	}
	signatureBytes, err := os.ReadFile(signature)
	if err != nil {
		t.Fatal(err)
	}
	inside := filepath.Join(dist, "owner-signature")
	write(inside, signatureBytes)
	link := filepath.Join(root, "signature-link")
	if err := os.Symlink(inside, link); err != nil {
		t.Fatal(err)
	}
	for _, input := range []string{inside, link} {
		if err := build("1.2.3", "BENCH_DAEMON_SIGNING_KEY_FILE="+sshKey, "BENCH_DAEMON_MLDSA_SIGNATURE_FILE="+input, "BENCH_DAEMON_MLDSA_PUBLIC_KEY_FILE="+public); err == nil {
			t.Fatalf("build accepted signature input %s inside dist", input)
		}
		got, err := os.ReadFile(inside)
		if err != nil || !bytes.Equal(got, signatureBytes) {
			t.Fatalf("input %s was modified: %v", inside, err)
		}
	}
	insidePublic := filepath.Join(dist, "owner-public")
	write(insidePublic, key.PublicKey().Bytes())
	if err := build("1.2.3", "BENCH_DAEMON_SIGNING_KEY_FILE="+sshKey, "BENCH_DAEMON_MLDSA_SIGNATURE_FILE="+signature, "BENCH_DAEMON_MLDSA_PUBLIC_KEY_FILE="+insidePublic); err == nil {
		t.Fatal("build accepted public key inside dist")
	}
	gotPublic, err := os.ReadFile(insidePublic)
	if err != nil || !bytes.Equal(gotPublic, key.PublicKey().Bytes()) {
		t.Fatalf("public key was modified: %v", err)
	}
	insideSSH := filepath.Join(dist, "owner-ssh-key")
	write(insideSSH, sshBytes)
	for _, input := range []string{insideSSH, "owner-ssh-key", "../dist/owner-ssh-key"} {
		if err := build("1.2.3", "BENCH_DAEMON_SIGNING_KEY_FILE="+input); err == nil {
			t.Fatalf("build accepted SSH key %s inside dist", input)
		}
		gotSSH, err := os.ReadFile(insideSSH)
		if err != nil || !bytes.Equal(gotSSH, sshBytes) {
			t.Fatalf("SSH key was modified: %v", err)
		}
	}
	configured := []string{"BENCH_DAEMON_SIGNING_KEY_FILE=" + sshKey, "BENCH_DAEMON_MLDSA_SIGNATURE_FILE=" + signature, "BENCH_DAEMON_MLDSA_PUBLIC_KEY_FILE=" + public}
	if err := build("1.2.3", configured...); err != nil {
		t.Fatal(err)
	}
	published := filepath.Join(dist, "checksums.txt.mldsa65")
	got, err := os.ReadFile(published)
	if err != nil || !bytes.Equal(got, signatureBytes) {
		t.Fatalf("published signature differs from approved bytes: %v", err)
	}
	if err := build("1.2.4", configured...); err == nil {
		t.Fatal("build accepted a previous release's signature")
	}
	if _, err := os.Stat(published); !os.IsNotExist(err) {
		t.Fatalf("rejected signature remains in dist: %v", err)
	}
}
