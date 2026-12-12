package standards

import (
	"regexp"
	"strings"
)

// LocalPathPlaceholder replaces every local path RedactLocalPaths finds.
const LocalPathPlaceholder = "[local path]"

// localPath finds a token that starts with `/`, `~/` or a Windows drive after the start of
// the text, whitespace, `(`, `,`, `:`, `'` or `"`, and runs to the next whitespace, `,`, `)`, `'`, `"` or the end.
var localPath = regexp.MustCompile(`(^|[\s(,:'"])((?:/|~/|[A-Za-z]:\\)[^\s,)'"]*)`)

// RedactLocalPaths returns text with every absolute local path replaced by LocalPathPlaceholder.
// flight-rules writes the candidate clone paths of a repository with several clones into a
// reason detail and a repository warning, and the paths of a person's machine do not belong
// on a server. A token starting with `//` is a URL and stays. The TypeScript twin in
// mission-local-paths.ts follows the same rule, and both read
// fixtures/local-paths/cases.json.
func RedactLocalPaths(text string) string {
	var redacted strings.Builder
	last := 0

	for _, match := range localPath.FindAllStringSubmatchIndex(text, -1) {
		path := text[match[4]:match[5]]
		if strings.HasPrefix(path, "//") {
			continue
		}

		redacted.WriteString(text[last:match[4]])
		redacted.WriteString(LocalPathPlaceholder)
		last = match[5]
	}
	redacted.WriteString(text[last:])

	return redacted.String()
}

// RedactLocalPaths replaces every local path in the free text of the status: reason details,
// repository warnings and top-level warnings. It changes the status in place.
func (s *MissionStatusV1PayloadStatus) RedactLocalPaths() {
	for i := range s.Startable {
		for j := range s.Startable[i].Reasons {
			s.Startable[i].Reasons[j].Detail = RedactLocalPaths(s.Startable[i].Reasons[j].Detail)
		}
	}
	for i := range s.InFlight {
		for j := range s.InFlight[i].Reasons {
			s.InFlight[i].Reasons[j].Detail = RedactLocalPaths(s.InFlight[i].Reasons[j].Detail)
		}
	}
	for i := range s.Mergeable {
		for j := range s.Mergeable[i].Reasons {
			s.Mergeable[i].Reasons[j].Detail = RedactLocalPaths(s.Mergeable[i].Reasons[j].Detail)
		}
	}
	for i := range s.AwaitingHuman {
		for j := range s.AwaitingHuman[i].Reasons {
			s.AwaitingHuman[i].Reasons[j].Detail = RedactLocalPaths(s.AwaitingHuman[i].Reasons[j].Detail)
		}
	}
	for i := range s.Blocked {
		for j := range s.Blocked[i].Reasons {
			s.Blocked[i].Reasons[j].Detail = RedactLocalPaths(s.Blocked[i].Reasons[j].Detail)
		}
	}
	for i := range s.Done {
		for j := range s.Done[i].Reasons {
			s.Done[i].Reasons[j].Detail = RedactLocalPaths(s.Done[i].Reasons[j].Detail)
		}
	}
	for i := range s.Repositories {
		if warning := s.Repositories[i].Warning; warning != nil {
			redacted := RedactLocalPaths(*warning)
			s.Repositories[i].Warning = &redacted
		}
	}
	for i := range s.Warnings {
		s.Warnings[i] = RedactLocalPaths(s.Warnings[i])
	}
}
