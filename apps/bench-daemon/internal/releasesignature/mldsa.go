// Package releasesignature defines the ML-DSA signature on a bench release manifest.
package releasesignature

import (
	"crypto/mldsa"
	"fmt"
)

// Context binds signatures to the bench release protocol.
const Context = "bench-daemon-release"

// MLDSA65Asset names the detached signature of checksums.txt in a release.
const MLDSA65Asset = "checksums.txt.mldsa65"

// VerifyMLDSA65 verifies the detached signature on the exact manifest bytes.
func VerifyMLDSA65(publicKey, manifest, signature []byte) error {
	key, err := mldsa.NewPublicKey(mldsa.MLDSA65(), publicKey)
	if err != nil {
		return fmt.Errorf("parse ML-DSA-65 public key: %w", err)
	}
	if err := mldsa.Verify(key, manifest, signature, &mldsa.Options{Context: Context}); err != nil {
		return fmt.Errorf("verify ML-DSA-65 signature: %w", err)
	}
	return nil
}
