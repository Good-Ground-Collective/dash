package standards

import (
	"regexp"
	"strings"
)

// LocalPathPlaceholder replaces every local path RedactLocalPaths finds.
const LocalPathPlaceholder = "[local path]"

// localPath finds a URL or a path after the start of the text, whitespace (space, tab,
// newline, vertical tab, form feed, carriage return or a no-break space), `(`, `[`, `<`,
// `,`, `:`, `;`, `'`, `"`, a backtick or `=`. A URL alternative is tried first: `//` and a
// character that is not `/`, whitespace, `,`, `)`, `]`, `>`, a backtick or a quote, up to
// the next whitespace, `,`, `)`, `]`, `>`, backtick or quote. It stays as it is and never
// takes the space continuation. Otherwise a token that starts with `/` (one or more, then
// a name and a second `/`, so a rooted path needs two segments), `~/` or a Windows drive
// is a path. It runs to the next whitespace, `,`, `)`, `]`, `>`, `'`, `"`, backtick
// or the end, and it may continue across one or more literal spaces (not tabs or newlines)
// into a next word that contains `/` or `\` and has no `:`, `,`, `)`, `]`, `>`, backtick
// or quote before it, so `/Users/a/Client Work/api` is one path. RedactLocalPaths decides
// by which group matched. `///` is not a URL, so `file:///Users/a/x` loses its path.
//
// The known limits: a name with several spaces, such as `My Client Work/api`, still leaks
// `Client Work/api`; a slashed word after a path, such as `/Users/a/x acme/repo more`
// giving `[local path] more`, is swallowed, which over-redacts and leaks nothing;
// `file://host/path`, with a host, stays as a URL; and a single-segment absolute path such
// as `/tmp` is not redacted.
var localPath = regexp.MustCompile(
	`(^|[ \t\n\v\f\r\x{00a0}(,:'"=` + "`" + `\[<;])(?:` +
		`(//[^/ \t\n\v\f\r\x{00a0},)'"` + "`" + `\]>][^ \t\n\v\f\r\x{00a0},)'"` + "`" + `\]>]*)|` +
		`((?:/+[^/ \t\n\v\f\r\x{00a0},)'"` + "`" + `\]>]+/|~/|[A-Za-z]:\\)[^ \t\n\v\f\r\x{00a0},)'"` + "`" + `\]>]*` +
		`(?: +[^ \t\n\v\f\r\x{00a0},)'":` + "`" + `\]>/\\]*[/\\][^ \t\n\v\f\r\x{00a0},)'"` + "`" + `\]>]*)*))`,
)

// RedactLocalPaths returns text with every absolute local path replaced by
// LocalPathPlaceholder. flight-rules writes the candidate clone paths of a repository
// with several clones into a reason detail and a repository warning, and the paths of a
// person's machine do not belong on a server. A URL stays; the rule is on localPath. The
// TypeScript twin, PatternMissionLocalPathRedactor in mission-local-path-redactor.ts,
// follows the same rule, and both read fixtures/local-paths/cases.json.
func RedactLocalPaths(text string) string {
	var redacted strings.Builder
	last := 0

	for _, match := range localPath.FindAllStringSubmatchIndex(text, -1) {
		if match[4] != -1 {
			continue
		}

		redacted.WriteString(text[last:match[6]])
		redacted.WriteString(LocalPathPlaceholder)
		last = match[7]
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
