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

// checksumsHeader is the first line a release's checksums.txt must have: a
// comment naming the release's tag. The signature covers it, so a signed
// checksums.txt copied from an older release into a newer tag is refused. The
// line is ignorable by checksumFor, so daemons that predate it still read the
// file.
func checksumsHeader(tag string) string {
	return "# " + tag
}

// checkChecksumsHeader refuses a checksums.txt whose first line is not the
// header for tag.
func checkChecksumsHeader(checksums, tag string) error {
	first, _, _ := strings.Cut(checksums, "\n")
	if want := checksumsHeader(tag); strings.TrimRight(first, "\r") != want {
		return fmt.Errorf("%w: %s must start with %q for this release, not %q", ErrBadSignature, checksumsAsset, want, first)
	}
	return nil
}
