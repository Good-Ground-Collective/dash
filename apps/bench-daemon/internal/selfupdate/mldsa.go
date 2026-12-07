package selfupdate

import (
	"context"
	"crypto/mldsa"
	"fmt"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/releasesignature"
)

func (u *Updater) verifyMLDSA65(ctx context.Context, release Release, manifest, publicKey []byte) error {
	url, err := release.assetURL(releasesignature.MLDSA65Asset)
	if err != nil {
		return fmt.Errorf("%w: %w", ErrBadSignature, err)
	}
	signature, err := u.download(ctx, url, int64(mldsa.MLDSA65().SignatureSize()))
	if err != nil {
		return fmt.Errorf("%w: read ML-DSA-65 signature: %w", ErrBadSignature, err)
	}
	if err := releasesignature.VerifyMLDSA65(publicKey, manifest, signature); err != nil {
		return fmt.Errorf("%w: %w", ErrBadSignature, err)
	}
	return nil
}
