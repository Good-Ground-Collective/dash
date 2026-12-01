package selfupdate

import (
	"errors"
	"fmt"
	"strings"
)

// ErrChecksumMismatch means a download does not match the SHA-256 that
// checksums.txt lists for it.
var ErrChecksumMismatch = errors.New("checksum mismatch")

// checksumFor finds asset's SHA-256 in sha256sum output, whose lines are the
// hex digest, a space, a space or `*`, and the file name.
func checksumFor(checksums, asset string) (string, error) {
	for line := range strings.Lines(checksums) {
		digest, name, found := strings.Cut(strings.TrimSpace(line), " ")
		if !found {
			continue
		}
		if strings.TrimPrefix(strings.TrimSpace(name), "*") == asset {
			return strings.ToLower(digest), nil
		}
	}
	return "", fmt.Errorf("%w: %s has no entry in %s", ErrAssetMissing, asset, checksumsAsset)
}
