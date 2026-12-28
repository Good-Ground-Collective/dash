package sandbox

import (
	"bytes"
	"errors"
	"regexp"
	"slices"
	"strings"
	"unicode"

	"github.com/moby/buildkit/frontend/dockerfile/parser"
)

const byteOrderMark = "\ufeff"

var (
	officialSyntax = regexp.MustCompile(`^(?:docker\.io/)?docker/dockerfile(?::[\w.-]+)?(?:@sha256:[a-f0-9]{64})?$`)
	directive      = regexp.MustCompile(`(?i)^(syntax|escape)\s*=\s*(\S*)`)
	plainEscape    = regexp.MustCompile("(?i)^(?:\ufeff)?#[ \t]*escape[ \t]*=[ \t]*`[ \t\r]*$")

	errForeignFrontend = errors.New("the Dockerfile's syntax directive names a frontend other than docker/dockerfile")
)

// withoutSyntax drops the line naming the official frontend, which could not be
// pulled, so that the engine uses its own. Any other frontend is refused.
func withoutSyntax(source []byte) ([]byte, error) {
	for {
		frontend, _, location, found := parser.DetectSyntax(source)
		if !found {
			return source, nil
		}
		if !officialSyntax.MatchString(frontend) {
			return nil, errForeignFrontend
		}
		lines := bytes.SplitAfter(source, []byte("\n"))
		index := location[0].Start.Line - 1
		if index < 0 || !bytes.HasPrefix(bytes.TrimPrefix(lines[index], []byte(byteOrderMark)), []byte("#")) {
			return source, nil
		}
		source = bytes.Join(slices.Delete(lines, index, index+1), nil)
	}
}

// checkDirectives refuses a directive among the comments at the top that only
// some versions of the engine would follow: one after a comment, a blank line
// or a directive that an older version does not know.
func checkDirectives(source []byte) error {
	if _, _, _, found := parser.DetectSyntax(source); found {
		return errors.New("the Dockerfile's syntax directive must be a comment, # syntax=docker/dockerfile:1")
	}
	for i, line := range strings.Split(string(source), "\n") {
		text := strings.TrimSpace(strings.TrimPrefix(line, byteOrderMark))
		if text == "" {
			continue
		}
		if !strings.HasPrefix(text, "#") {
			return nil
		}
		found := directive.FindStringSubmatch(strings.TrimLeftFunc(text, func(r rune) bool { return r == '#' || unicode.IsSpace(r) }))
		if found == nil {
			continue
		}
		name, value := strings.ToLower(found[1]), found[2]
		if name == "syntax" && !officialSyntax.MatchString(value) {
			return errForeignFrontend
		}
		if name == "escape" && value != string(parser.DefaultEscapeToken) && (i > 0 || !plainEscape.MatchString(line)) {
			return errors.New("an escape directive must be the first line of the Dockerfile, or follow only its syntax directive")
		}
	}
	return nil
}
