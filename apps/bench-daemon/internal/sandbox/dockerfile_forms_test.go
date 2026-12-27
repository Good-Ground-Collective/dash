package sandbox_test

import (
	"strings"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
)

// TestADockerfileAnEngineCouldReadDifferentlyIsRefused names an image of the
// daemon's cache wherever the form can hold one, in ways that one version of the
// engine or another reads as that image and a plain reading does not.
func TestADockerfileAnEngineCouldReadDifferentlyIsRefused(t *testing.T) {
	const (
		cached  = "dash-sandbox/name:abc"
		onEpoch = "ARG SOURCE_DATE_EPOCH=0010\n"
	)
	cases := []struct{ name, dockerfile, says string }{
		{"ONBUILD COPY under another escape", "# escape=`\nFROM scratch\nONBUILD COPY --fr\\om=" + cached + " / /\n", ""},
		{"ONBUILD RUN under another escape", "# escape=`\nFROM scratch\nONBUILD RUN --mo\\unt=from=" + cached + ",target=/x true\n", ""},
		{"ONBUILD naming nothing under another escape", "# escape=`\nFROM scratch\nONBUILD RUN true\n", "remove the escape directive"},
		{"ONBUILD with its flags ended first", "FROM scratch\nONBUILD -- COPY --from=" + cached + " / /\n", ""},
		{"an escaped flag under ONBUILD", "FROM scratch\nONBUILD COPY --fr\\om=" + cached + " / /\n", "kept for"},
		{"a continued flag under ONBUILD", "FROM scratch\nONBUILD COPY --fr\\\nom=" + cached + " / /\n", "kept for"},

		{"TARGETOSVERSION", "ARG TARGETOSVERSION\nFROM node:24$TARGETOSVERSION\n", "cannot be worked out"},
		{"BUILDOSVERSION not declared", "FROM node${BUILDOSVERSION+x}\n", "cannot be worked out"},
		{"SOURCE_DATE_EPOCH rewritten", onEpoch + "FROM alpine:${SOURCE_DATE_EPOCH}\n", "cannot be worked out"},
		{"SOURCE_DATE_EPOCH through another ARG", onEpoch + "ARG T=$SOURCE_DATE_EPOCH\nFROM alpine:$T\n", "cannot be worked out"},
		{"SOURCE_DATE_EPOCH naming a stage", "ARG SOURCE_DATE_EPOCH=a\nFROM scratch AS a\n", "number of seconds"},
		{"SOURCE_DATE_EPOCH naming a context", "ARG SOURCE_DATE_EPOCH=context\nFROM scratch\n", "number of seconds"},
		{"TARGETPLATFORM in an image", "FROM node:${TARGETPLATFORM:+x}\n", "cannot be worked out"},
		{"TARGETPLATFORM given a value", "ARG TARGETPLATFORM=x\nFROM node:$TARGETPLATFORM\n", "cannot be worked out"},
		{"BUILDPLATFORM through another ARG", "ARG P=${BUILDPLATFORM:+x}\nFROM node:$P\n", "cannot be worked out"},

		{"a suffix removed", "ARG I=" + cached + "x\nFROM ${I%x}\n", "cannot be worked out"},
		{"a prefix removed", "ARG I=x" + cached + "\nFROM ${I#x}\n", "cannot be worked out"},
		{"a part replaced", "ARG I=node\nARG J=${I/node/redis}\nFROM $J\n", "cannot be worked out"},
		{"a value required", "ARG I=node\nFROM ${I:?x}\n", "cannot be worked out"},
		{"an escape in an ARG", "ARG I=no\\de\nFROM $I\n", "cannot be worked out"},
		{"quotes inside a word", "FROM no\"de\"\n", "cannot be worked out"},
		{"a variable no ARG declares", "FROM ${NOWHERE:-node}\n", "cannot be worked out"},
		{"whether an ARG without a value is set", "ARG B\nFROM node${B--slim}\n", "cannot be worked out"},
		{"an ARG declared again without its value", "ARG A=-slim\nARG A\nFROM node$A\n", "cannot be worked out"},
		{"an engine's ARG in a default not taken", "ARG A=node\nFROM ${A:-$TARGETARCH}\n", "cannot be worked out"},
		{"an engine's ARG in an alternative not taken", "ARG A=\"\"\nFROM node${A:+$TARGETARCH}\n", "cannot be worked out"},
		{"an unknown ARG in a default not taken", "ARG U=${TARGETARCH%x}\nARG A=node\nARG C=${A:-${U}}\nFROM $C\n", "cannot be worked out"},

		{"a decoy of the base in a comment", "FROM scratch\nRUN \\\n# --mount=type=bind,from=" + base + ":x\n--mount=type=bind,from=" + base + ":local,target=/x true\n", "could not be replaced"},
		{"a decoy of the base in a mount's value", "FROM scratch\nRUN --mount=type=bind,target=/a=from=" + base + ":x,from=" + base + ":local true\n", "could not be replaced"},
		{"the base continued on another line", "FROM scratch\nCOPY --from=" + base[:20] + "\\\n" + base[20:] + ":local / /\n", "could not be replaced"},
		{"a flag of the base's FROM holding a space", "ARG P=linux/arm64\nFROM --platform=\"${P:-x y}\" " + base + "\n", "without quotes, escapes and spaces"},

		{"a stage in another case", "FROM scratch AS secret\nFROM Secret\n", "in case"},
		{"a stage in another case through an ARG", "ARG S=SECRET\nFROM scratch AS secret\nFROM $S\n", "in case"},

		{"a quote in a mount", "FROM scratch\nRUN --mount='type=bind,\"from=" + cached + "\",target=/x' true\n", "without quotes, escapes and spaces"},
		{"a mount quoted late", "FROM scratch\nRUN --mount=type=bind,target=/x,from=no\\\"de\\\" true\n", "without quotes, escapes and spaces"},
		{"two froms in a mount", "FROM scratch AS a\nRUN --mount=type=bind,from=node,from=a,target=/x true\n", "more than one from"},
		{"a dollar at the end of a mount's from", "FROM scratch\nRUN --mount=type=bind,from=node$,target=/x true\n", "plain name"},

		{"a quote in COPY", "FROM scratch\nCOPY --from=no\\'de / /\n", "without quotes, escapes and spaces"},
		{"a character no name has", "FROM node+x\n", "plain name"},
		{"an empty tag", "FROM scratch\nCOPY --from=node: / /\n", "plain name"},

		{"flags of a COPY after they ended", "FROM scratch\nCOPY -- --from=" + cached + " / /\n", "remove the --"},
		{"from given twice", "FROM scratch AS a\nCOPY --from=node --from=a / /\n", "duplicate flag"},
		{"a flag in capitals", "FROM scratch\nCOPY --FROM=" + cached + " / /\n", "unknown flag"},
		{"a flag hidden by a quote under another escape", "# escape=`\nFROM scratch\nCOPY --chown=\"a`\" --from=" + cached + "\" / /\n", "without quotes, escapes and spaces"},
		{"a flag hidden by a letter beyond ASCII", "FROM scratch\nCOPY --chown=\u00c0--from=" + cached + " / /\n", "without quotes, escapes and spaces"},

		{"a heredoc with a space", "FROM scratch\nRUN cat << RUN\nCOPY --from=" + cached + " / /\nRUN\n", "written as <<NAME"},
		{"a heredoc in quotes", "FROM scratch\nRUN echo ' <<RUN '\nCOPY . /\nRUN true\n", "written as <<NAME"},
		{"a heredoc after a list", "FROM scratch\nRUN [\"true\"] <<RUN\nCOPY --from=" + cached + " / /\nRUN\n", "must not start with ["},

		{"a heredoc after a variable not every engine can expand", "FROM scratch\nRUN echo ${A/x/y} <<RUN\nCOPY --from=" + cached + " / /\nRUN\n", "a line with a heredoc"},

		{"an escape after another directive", "# check=skip=all\n# escape=`\nFROM scratch\nCOPY --fr\\om=node / /\n", "first line"},
		{"an escape after a comment", "# why\n# escape=`\nFROM node\n", "first line"},
		{"an escape after a blank line", "\n# escape=`\nFROM node\n", "first line"},
		{"another frontend after a comment", "# why\n# syntax=" + cached + "\nFROM node\n", "frontend"},
		{"another frontend after a blank line", "\n# syntax=" + cached + "\nFROM node\n", "frontend"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			h := newHarness()

			_, err := h.builder.Build(t.Context(), request(dockerfileRepository(t, tc.dockerfile)))

			if failure := wantCode(t, err, sandbox.CodeImageFailed); !strings.Contains(failure.Message, tc.says) {
				t.Errorf("message = %q, want it to say %q", failure.Message, tc.says)
			}
			if h.log.count("pull") != 0 || len(h.engine.built()) != 0 {
				t.Errorf("events = %v, want nothing pulled or built", h.log.all())
			}
		})
	}
}
