package sandbox

import (
	"errors"
	"regexp"
	"strings"

	"github.com/moby/buildkit/frontend/dockerfile/instructions"
	"github.com/moby/buildkit/frontend/dockerfile/parser"
	"github.com/moby/buildkit/frontend/dockerfile/shell"
)

const (
	sourceDateEpoch = "SOURCE_DATE_EPOCH"

	howToNameAnArg = "give each variable a plain value with ARG before the first FROM, and use it as $NAME, ${NAME}, ${NAME:-word}, ${NAME-word}, ${NAME:+word} or ${NAME+word}"
)

var (
	// plainWord is a word without spaces or escapes, quoted as a whole or not at
	// all.
	plainWord = regexp.MustCompile("^(?:[!#-&(-\\[\\]-_a-~]*|\"[!#-&(-\\[\\]-_a-~]*\"|'[!#-&(-\\[\\]-_a-~]*')$")
	// plainVariable is a use of a variable that every version of the engine
	// reads alike: its name, and what follows the name in braces.
	plainVariable = regexp.MustCompile(`\$(?:\{([A-Za-z_]\w*)(\}|:?[-+])|([A-Za-z_]\w*))`)
	ownPlatform   = regexp.MustCompile(`^\$(?:\{((?:BUILD|TARGET)PLATFORM)\}|((?:BUILD|TARGET)PLATFORM))$`)
	epochSeconds  = regexp.MustCompile(`^\d*$`)
)

// buildArg is what the ARGs before the first FROM say of one variable.
type buildArg struct {
	value string
	// given is false for an ARG that only declares its name.
	given bool
	// known is false when an engine could have another value for it.
	known bool
}

// buildArgs are the variables a FROM can use, by name.
type buildArgs map[string]buildArg

// declare reads one ARG. A value that cannot be worked out is no error, since
// nothing may use it, except for SOURCE_DATE_EPOCH, whose value the engine
// itself looks up as a stage or a build context when it is not a number.
func (a buildArgs) declare(declared []instructions.KeyValuePairOptional) error {
	for _, arg := range declared {
		if arg.Value == nil {
			before, again := a[arg.Key]
			a[arg.Key] = buildArg{given: before.given, known: !again}
			continue
		}
		value, known := a.expand(*arg.Value)
		if arg.Key == sourceDateEpoch && (!known || !epochSeconds.MatchString(value)) {
			return errors.New("the value of ARG SOURCE_DATE_EPOCH must be a number of seconds")
		}
		a[arg.Key] = buildArg{value: value, given: true, known: known}
	}
	return nil
}

// expand is word with the ARGs put in. known is false when an engine could read
// it as something else: it uses a form or a variable that not every version
// treats alike, even in a branch that is not taken.
func (a buildArgs) expand(word string) (value string, known bool) {
	uses := plainVariable.FindAllStringSubmatch(word, -1)
	if !plainWord.MatchString(word) || len(uses) != strings.Count(word, "$") {
		return "", false
	}
	for _, use := range uses {
		name, operator := use[1]+use[3], use[2]
		arg, declared := a[name]
		if !declared || !arg.known || isEngineArg(name) {
			return "", false
		}
		if asksWhetherSet := operator == "-" || operator == "+"; asksWhetherSet && !arg.given {
			return "", false
		}
	}

	var env []string
	for name, arg := range a {
		if arg.given {
			env = append(env, name+"="+arg.value)
		}
	}
	value, _, err := shell.NewLex(parser.DefaultEscapeToken).ProcessWord(word, shell.EnvsFromSlice(env))
	return value, err == nil
}

// isOwnPlatform says whether word is one of the two variables that hold the
// engine's own platform, by itself and with no value of the Dockerfile's.
func (a buildArgs) isOwnPlatform(word string) bool {
	name := ownPlatform.FindStringSubmatch(word)
	return name != nil && !a[name[1]+name[2]].given
}

// isEngineArg says whether the engine gives the ARG a value of its own, or
// changes the one it was given.
func isEngineArg(name string) bool {
	switch name {
	case "BUILDPLATFORM", "BUILDOS", "BUILDOSVERSION", "BUILDARCH", "BUILDVARIANT",
		"TARGETPLATFORM", "TARGETOS", "TARGETOSVERSION", "TARGETARCH", "TARGETVARIANT", "TARGETSTAGE",
		sourceDateEpoch:
		return true
	}
	return strings.HasPrefix(name, "BUILDKIT_")
}
