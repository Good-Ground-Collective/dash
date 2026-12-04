// Command release-signature signs and verifies bench release checksums with ML-DSA-65.
package main

import (
	"crypto/mldsa"
	"crypto/rand"
	"fmt"
	"os"
)

const releaseContext = "bench-daemon-release"

func run(args []string) error {
	if len(args) != 4 || (args[0] != "sign" && args[0] != "verify") {
		return fmt.Errorf("usage: release-signature sign|verify key-file checksums-file signature-file")
	}
	keyBytes, err := os.ReadFile(args[1])
	if err != nil {
		return fmt.Errorf("read key: %w", err)
	}
	message, err := os.ReadFile(args[2])
	if err != nil {
		return fmt.Errorf("read checksums: %w", err)
	}
	options := &mldsa.Options{Context: releaseContext}
	if args[0] == "sign" {
		key, err := mldsa.NewPrivateKey(mldsa.MLDSA65(), keyBytes)
		if err != nil {
			return fmt.Errorf("parse private key: %w", err)
		}
		signature, err := key.Sign(rand.Reader, message, options)
		if err != nil {
			return fmt.Errorf("sign checksums: %w", err)
		}
		if err := os.WriteFile(args[3], signature, 0644); err != nil {
			return fmt.Errorf("write signature: %w", err)
		}
		return nil
	}
	key, err := mldsa.NewPublicKey(mldsa.MLDSA65(), keyBytes)
	if err != nil {
		return fmt.Errorf("parse public key: %w", err)
	}
	signature, err := os.ReadFile(args[3])
	if err != nil {
		return fmt.Errorf("read signature: %w", err)
	}
	if err := mldsa.Verify(key, message, signature, options); err != nil {
		return fmt.Errorf("verify checksums: %w", err)
	}
	return nil
}

func main() {
	if err := run(os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
