package sandbox

import "strings"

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
