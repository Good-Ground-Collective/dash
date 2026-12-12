package standards

import (
	"regexp"
	"strings"
)

// LocalPathPlaceholder replaces every local path RedactLocalPaths finds.
const LocalPathPlaceholder = "[local path]"

// localPath finds a token that starts with `/`, `~/` or a Windows drive after the start
// of the text, whitespace (space, tab, newline, vertical tab, form feed, carriage return
// or a no-break space), `(`, `,`, `:`, `'` or `"`. It runs to the next whitespace, `,`,
// `)`, `'`, `"` or the end, and it may continue across a single literal space into a next
// word that contains `/` or `\` and has no `:`, `,`, `)` or quote before it, so that
// `/Users/a/Client Work/api` is one path. The limit: a name with several spaces, such as
// `My Client Work/api`, still leaks `Client Work/api`.
var localPath = regexp.MustCompile(
	`(^|[ \t\n\v\f\r\x{00a0}(,:'"])` +
		`((?:/|~/|[A-Za-z]:\\)[^ \t\n\v\f\r\x{00a0},)'"]*` +
		`(?: [^ \t\n\v\f\r\x{00a0},)'":/\\]*[/\\][^ \t\n\v\f\r\x{00a0},)'"]*)*)`,
)

// RedactLocalPaths returns text with every absolute local path replaced by
// LocalPathPlaceholder. flight-rules writes the candidate clone paths of a repository
// with several clones into a reason detail and a repository warning, and the paths of a
// person's machine do not belong on a server. A token starting with `//` is a URL and
// stays. The TypeScript twin in mission-local-path-redactor.ts follows the same rule,
// and both read fixtures/local-paths/cases.json.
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

// RedactStatusLocalPaths replaces every local path in the free text of the status: reason
// details, repository warnings, top-level warnings, settle reasons and cross-epic
// justifications. It changes the status in place.
func RedactStatusLocalPaths(status *MissionStatusV1PayloadStatus) {
	redactReasonDetails(status)
	redactRepositoryWarnings(status)
	redactSettleReasons(status)
	redactJustifications(status)
	for i := range status.Warnings {
		status.Warnings[i] = RedactLocalPaths(status.Warnings[i])
	}
}

func redactReasonDetails(status *MissionStatusV1PayloadStatus) {
	for i := range status.Startable {
		for j := range status.Startable[i].Reasons {
			reason := &status.Startable[i].Reasons[j]
			reason.Detail = RedactLocalPaths(reason.Detail)
		}
	}
	for i := range status.InFlight {
		for j := range status.InFlight[i].Reasons {
			reason := &status.InFlight[i].Reasons[j]
			reason.Detail = RedactLocalPaths(reason.Detail)
		}
	}
	for i := range status.Mergeable {
		for j := range status.Mergeable[i].Reasons {
			reason := &status.Mergeable[i].Reasons[j]
			reason.Detail = RedactLocalPaths(reason.Detail)
		}
	}
	for i := range status.AwaitingHuman {
		for j := range status.AwaitingHuman[i].Reasons {
			reason := &status.AwaitingHuman[i].Reasons[j]
			reason.Detail = RedactLocalPaths(reason.Detail)
		}
	}
	for i := range status.Blocked {
		for j := range status.Blocked[i].Reasons {
			reason := &status.Blocked[i].Reasons[j]
			reason.Detail = RedactLocalPaths(reason.Detail)
		}
	}
	for i := range status.Done {
		for j := range status.Done[i].Reasons {
			reason := &status.Done[i].Reasons[j]
			reason.Detail = RedactLocalPaths(reason.Detail)
		}
	}
}

func redactRepositoryWarnings(status *MissionStatusV1PayloadStatus) {
	for i := range status.Repositories {
		if warning := status.Repositories[i].Warning; warning != nil {
			redacted := RedactLocalPaths(*warning)
			status.Repositories[i].Warning = &redacted
		}
	}
}

func redactSettleReasons(status *MissionStatusV1PayloadStatus) {
	if status.Run == nil {
		return
	}
	for i := range status.Run.Settled {
		settled := &status.Run.Settled[i]
		settled.Reason = RedactLocalPaths(settled.Reason)
	}
}

func redactJustifications(status *MissionStatusV1PayloadStatus) {
	for i := range status.CrossEpicEdges {
		if justification := status.CrossEpicEdges[i].Justification; justification != nil {
			redacted := RedactLocalPaths(*justification)
			status.CrossEpicEdges[i].Justification = &redacted
		}
	}
}
