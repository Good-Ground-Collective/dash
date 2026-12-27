package sandbox

import (
	"strings"

	"github.com/containerd/platforms"
)

// samePlatform says whether asked, written as os/arch or os/arch/variant, is the
// platform own in any spelling Docker reads as it. One that also asks for a
// version or features of the system, in brackets, is not.
func samePlatform(asked, own string) bool {
	if !strings.Contains(asked, "/") || strings.ContainsAny(asked, "()") {
		return false
	}
	wanted, err := platforms.Parse(asked)
	if err != nil {
		return false
	}
	held, err := platforms.Parse(own)
	if err != nil {
		return false
	}
	wanted, held = platforms.Normalize(wanted), platforms.Normalize(held)
	return wanted.OS == held.OS && wanted.Architecture == held.Architecture && wanted.Variant == held.Variant
}
