package tasks

import (
	"regexp"
	"strings"
)

var githubRemote = regexp.MustCompile(`^(?:https://(?:[^@/]+@)?github\.com/|ssh://git@github\.com/|git@github\.com:)([^/\s]+)/([^/\s]+?)(?:\.git)?/?$`)

// GitHubRepository reads the owner and repository out of the URL of a GitHub
// remote, in the forms https://github.com/owner/repo(.git) and
// git@github.com:owner/repo(.git), and says whether it was one.
func GitHubRepository(remote string) (string, bool) {
	parts := githubRemote.FindStringSubmatch(strings.TrimSpace(remote))
	if parts == nil {
		return "", false
	}
	return parts[1] + "/" + parts[2], true
}
