// Command release-signature signs and verifies bench release checksums with ML-DSA-65.
package main

import (
	"context"
	"crypto/mldsa"
	"crypto/rand"
	"fmt"
	"os"
)

const releaseContext = "bench-daemon-release"

func run(ctx context.Context, args []string) error {
	if len(args) != 4 || (args[0] != "sign" && args[0] != "verify") {
		return fmt.Errorf("usage: release-signature sign|verify key-file checksums-file signature-file")
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	keyBytes, err := os.ReadFile(args[1])
	if err != nil {
		return fmt.Errorf("read key: %w", err)
	}
	if err := ctx.Err(); err != nil {
		return err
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
		if err := ctx.Err(); err != nil {
			return err
		}
		file, err := os.OpenFile(args[3], os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0644)
		if err != nil {
			return fmt.Errorf("create signature: %w", err)
		}
		_, writeErr := file.Write(signature)
		closeErr := file.Close()
		if writeErr != nil {
			return fmt.Errorf("write signature: %w", writeErr)
		}
		if closeErr != nil {
			return fmt.Errorf("close signature: %w", closeErr)
		}
		return nil
	}
	key, err := mldsa.NewPublicKey(mldsa.MLDSA65(), keyBytes)
	if err != nil {
		return fmt.Errorf("parse public key: %w", err)
	}
	if err := ctx.Err(); err != nil {
		return err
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
	if err := run(context.Background(), os.Args[1:]); err != nil {
		_, _ = fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
