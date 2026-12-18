package standards

import (
	"crypto/sha256"
	"encoding/hex"
	"regexp"
	"strings"
)

// MissionScopeKey is the one canonical key a mission's notes are filed under.
// Repository is empty when unknown.
type MissionScopeKey struct {
	Repository string `json:"repository"`
	Kind       string `json:"kind"`
	ID         string `json:"id"`
}

const ownerOrRepository = `[A-Za-z0-9_.-]+`

var (
	githubIssueURL   = regexp.MustCompile(`^https?://github\.com/(` + ownerOrRepository + `)/(` + ownerOrRepository + `)/issues/(\d+)(?:[/?#]|$)`)
	githubProjectURL = regexp.MustCompile(`^https?://github\.com/(?:orgs|users)/(` + ownerOrRepository + `)/projects/(\d+)(?:[/?#]|$)`)
	jiraBrowseURL    = regexp.MustCompile(`^https?://[^/]+/browse/([^/?#]+)(?:[/?#]|$)`)
	qualifiedIssue   = regexp.MustCompile(`^(` + ownerOrRepository + `)/(` + ownerOrRepository + `)#(\d+)$`)
	qualifiedProject = regexp.MustCompile(`^(` + ownerOrRepository + `)/projects/(\d+)$`)
	bareNumber       = regexp.MustCompile(`^\d+$`)
)

// MissionScopeKeyOf turns an epic or initiative reference into the key notes
// are filed under, and reports false when the id is empty. An epic is filed
// under its repository and issue number. An initiative is a GitHub Project,
// which belongs to an owner, so its repository is the owner. Anything else,
// such as a Jira key, has no repository and is upper-cased. Trimming and case
// changes touch ASCII only, and the patterns match the ASCII-lowercased id so no
// non-ASCII letter folds into [A-Za-z]. The TypeScript twin, MissionScopeKey in
// mission-scope-key.ts, follows the same rules, and both read
// fixtures/mission-scope-keys/cases.json.
// The kind must be "epic" or "initiative"; any other kind reports false.
func MissionScopeKeyOf(kind, id, repository string) (MissionScopeKey, bool) {
	id = strings.Trim(id, " \t\n\r")
	repository = asciiLower(strings.Trim(repository, " \t\n\r"))
	if id == "" {
		return MissionScopeKey{}, false
	}

	key := MissionScopeKey{Kind: kind}
	switch kind {
	case "epic":
		key.Repository, key.ID = placeEpic(id, repository)
	case "initiative":
		key.Repository, key.ID = placeInitiative(id, repository)
	default:
		return MissionScopeKey{}, false
	}

	return key, true
}

// Name is the name the bench stores a mission's recall set under, without the
// `.json`: the kind and the SHA-256 of the key.
func (k MissionScopeKey) Name() string {
	digest := sha256.Sum256([]byte(k.Repository + "\n" + k.Kind + "\n" + k.ID))

	return k.Kind + "-" + hex.EncodeToString(digest[:])
}

func placeEpic(id, repository string) (string, string) {
	lowered := asciiLower(id)
	if match := githubIssueURL.FindStringSubmatch(lowered); match != nil {
		return asciiLower(match[1] + "/" + match[2]), match[3]
	}
	if match := qualifiedIssue.FindStringSubmatch(id); match != nil {
		return asciiLower(match[1] + "/" + match[2]), match[3]
	}
	if bareNumber.MatchString(id) {
		return repository, id
	}

	return placeTrackerKey(id)
}

func placeInitiative(id, repository string) (string, string) {
	lowered := asciiLower(id)
	if match := githubProjectURL.FindStringSubmatch(lowered); match != nil {
		return asciiLower(match[1]), match[2]
	}
	if match := qualifiedProject.FindStringSubmatch(lowered); match != nil {
		return asciiLower(match[1]), match[2]
	}
	if match := qualifiedIssue.FindStringSubmatch(id); match != nil {
		return asciiLower(match[1]), match[3]
	}
	if bareNumber.MatchString(id) {
		owner, _, _ := strings.Cut(repository, "/")

		return owner, id
	}

	return placeTrackerKey(id)
}

func placeTrackerKey(id string) (string, string) {
	if match := jiraBrowseURL.FindStringSubmatch(asciiLower(id)); match != nil {
		id = match[1]
	}

	return "", asciiUpper(id)
}

func asciiLower(text string) string {
	return strings.Map(func(r rune) rune {
		if r >= 'A' && r <= 'Z' {
			return r + ('a' - 'A')
		}

		return r
	}, text)
}

func asciiUpper(text string) string {
	return strings.Map(func(r rune) rune {
		if r >= 'a' && r <= 'z' {
			return r - ('a' - 'A')
		}

		return r
	}, text)
}
