package sandbox

import (
	"fmt"
	"regexp"
	"strings"
)

// imageName is the shape of an image's name: a path that can start with a
// registry and its port, then a tag, a digest or both.
var imageName = regexp.MustCompile(`^[\w.-]+(?::\d+)?(?:/[\w.-]+)*(?::[\w.-]+)?(?:@sha256:[a-fA-F0-9]{64})?$`)

// checkImageName refuses a name holding anything an engine could still take
// for a variable, a quote or an escape.
func checkImageName(name string) error {
	if !imageName.MatchString(name) {
		return fmt.Errorf("the image %q must be written out as a plain name, with no variable, quote or escape", name)
	}
	return nil
}

// namesCache says whether ref names something in the name space the daemon
// keeps built images under, in any form Docker reads as it. Pulling such a name
// from Docker Hub would write a tag of the cache.
func namesCache(ref string) bool {
	host, rest, found := strings.Cut(ref, "/")
	if found && (strings.EqualFold(host, "docker.io") || strings.EqualFold(host, "index.docker.io")) {
		ref = rest
	}
	return strings.HasPrefix(ref, cacheRepository)
}
