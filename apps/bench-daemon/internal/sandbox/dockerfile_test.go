package sandbox_test

import (
	"slices"
	"strings"
	"testing"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
)

const (
	base       = "ghcr.io/good-ground-collective/dash-bench-sandbox"
	substitute = releaseBase
)

func pulls(h *harness) []string {
	var found []string
	for _, event := range h.log.all() {
		if ref, ok := strings.CutPrefix(event, "pull "); ok && !strings.HasPrefix(ref, substitute+" ") {
			found = append(found, strings.TrimSpace(ref))
		}
	}
	return found
}

func TestADockerfileGetsTheDaemonsBaseAndItsOtherImagesPulled(t *testing.T) {
	digest := "@sha256:" + strings.Repeat("a", 64)
	cases := []struct {
		name, dockerfile, want string
		pulls                  []string
	}{
		{"a tag", "FROM " + base + ":old\n", "FROM " + substitute + "\n", nil},
		{"no tag", "FROM " + base + "\n", "FROM " + substitute + "\n", nil},
		{"a digest", "FROM " + base + digest + "\n", "FROM " + substitute + "\n", nil},
		{"lower case, a platform and a name", "from --platform=$BUILDPLATFORM " + base + " as build\nFROM build\n",
			"FROM --platform=$BUILDPLATFORM " + substitute + " as build\nFROM build\n", nil},
		{"a continued line with a comment", "FROM \\\n  # why\n  " + base + ":x \\\n  AS one\nRUN true\n",
			"FROM " + substitute + " AS one\nRUN true\n", nil},
		{"another escape", "# escape=`\nFROM `\n" + base + "\nRUN dir c:\\\n", "# escape=`\nFROM " + substitute + "\nRUN dir c:\\\n", nil},
		{"a byte order mark and CRLF", "\ufeffFROM " + base + "\r\nRUN true\r\n", "FROM " + substitute + "\nRUN true\r\n", nil},
		{"the base through an ARG", "ARG B=" + base + "\nARG T=${B}:v1\nFROM $T\n", "ARG B=" + base + "\nARG T=${B}:v1\nFROM " + substitute + "\n", nil},
		{"ARG forms", "ARG A=node\nARG B\nFROM $A\nFROM ${A}:1\nFROM ${B:-redis}\nFROM ${B-postgres}\nFROM alpine${A:+:3}\n", "",
			[]string{"node:latest", "node:1", "redis:latest", "postgres:latest", "alpine:3"}},
		{"a platform", "ARG P=linux/arm64\nFROM --platform=linux/amd64 node AS a\nFROM --platform=$P node\nFROM --platform=${TARGETPLATFORM} redis\n", "",
			[]string{"node:latest linux/amd64", "node:latest linux/arm64", "redis:latest"}},
		{"the same image twice", "FROM node\nFROM node\n", "", []string{"node:latest"}},
		{"stages and scratch", "FROM scratch AS Empty\nFROM empty\nCOPY --from=EMPTY / /\nCOPY --from=0 / /\nCOPY --from=scratch / /\n", "", nil},
		{"a heredoc", "FROM node\nRUN <<EOF\nFROM private\nCOPY --from=private / /\nEOF\n", "", []string{"node:latest"}},
		{"COPY and mounts", "FROM node AS a\nCOPY --from=redis / /\nRUN --mount=type=bind,from=postgres,target=/x true\nRUN --mount=type=cache,target=/c --mount=from=a,target=/y true\nONBUILD COPY --from=alpine / /\n", "",
			[]string{"node:latest", "redis:latest", "postgres:latest", "alpine:latest"}},
		{"the base in COPY and a mount", "FROM scratch\nCOPY --from=" + base + ":old /a /b\nRUN --mount=from=\"" + base + "\",target=/x echo from=" + base + "\n",
			"FROM scratch\nCOPY --from=" + substitute + " /a /b\nRUN --mount=from=\"" + substitute + "\",target=/x echo from=" + base + "\n", nil},
		{"the official frontend", "# syntax=docker/dockerfile:1.7\n# escape=`\nFROM " + base + "\n", "# escape=`\nFROM " + substitute + "\n", nil},
		{"the official frontend after a shebang", "#!/usr/bin/env docker\n# syntax=docker.io/docker/dockerfile:1\nFROM node\n",
			"#!/usr/bin/env docker\nFROM node\n", []string{"node:latest"}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			h := newHarness()

			_, err := h.builder.Build(t.Context(), request(dockerfileRepository(t, tc.dockerfile)))

			if err != nil {
				t.Fatalf("Build() failed: %v", err)
			}
			want := tc.want
			if want == "" {
				want = tc.dockerfile
			}
			if diff := cmp.Diff(want, h.engine.built()[0].files["Dockerfile"]); diff != "" {
				t.Errorf("Dockerfile (-want +got):\n%s", diff)
			}
			if got := pulls(h); !slices.Equal(got, tc.pulls) {
				t.Errorf("pulled %v, want %v", got, tc.pulls)
			}
		})
	}
}

func TestADockerfileThatCannotBeBuiltSafelyIsRefused(t *testing.T) {
	cases := []struct{ name, dockerfile string }{
		{"another frontend", "# syntax=evil/frontend\nFROM node\n"},
		{"another frontend after a shebang", "#!/bin/sh\n# syntax=evil/frontend\nFROM node\n"},
		{"a slash directive", "//syntax=evil/frontend\nFROM node\n"},
		{"a JSON directive", "{\"syntax\": \"evil/frontend\"}\n"},
		{"starts with RUN", "RUN true\nFROM node\n"},
		{"nothing", "# only a comment\n"},
		{"an image that is not known", "ARG X\nFROM $X\n"},
		{"an image of the engine's platform", "FROM node-$TARGETARCH\n"},
		{"a platform ARG through another", "ARG A=$TARGETARCH\nFROM node-$A\n"},
		{"the engine's cache namespace", "ARG BUILDKIT_CACHE_MOUNT_NS=x\nFROM $BUILDKIT_CACHE_MOUNT_NS\n"},
		{"a platform that is not known", "FROM --platform=$NOWHERE node\n"},
		{"a variable in COPY", "FROM node\nARG X=redis\nCOPY --from=$X / /\n"},
		{"a variable in a mount", "FROM node\nRUN --mount=from=${X},target=/x true\n"},
		{"a variable as a mount key", "FROM node\nRUN --mount=$X=redis,target=/x true\n"},
		{"too many words", "FROM node AS\n"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			h := newHarness()

			_, err := h.builder.Build(t.Context(), request(dockerfileRepository(t, tc.dockerfile)))

			wantCode(t, err, sandbox.CodeImageFailed)
			if len(h.engine.built()) != 0 || h.log.count("create") != 0 {
				t.Errorf("events = %v, want nothing built or created", h.log.all())
			}
		})
	}
}

func TestABaseWhoseTriggersReadAnotherImageIsRefused(t *testing.T) {
	cases := []struct {
		trigger string
		refused bool
	}{
		{"COPY --from=someones-private-image / /", true},
		{"RUN --mount=from=someones-private-image,target=/x true", true},
		{"COPY . /app", false},
	}
	for _, tc := range cases {
		t.Run(tc.trigger, func(t *testing.T) {
			h := newHarness()
			h.engine.onBuild["node:latest"] = []string{tc.trigger}

			_, err := h.builder.Build(t.Context(), request(dockerfileRepository(t, "FROM node\n")))

			if (err != nil) != tc.refused {
				t.Fatalf("Build() = %v, want refused %v", err, tc.refused)
			}
		})
	}
}

func TestAnImageOfADockerfileThatCannotBePulledIsNamed(t *testing.T) {
	h := newHarness()
	h.engine.pullErrs["private-image:latest"] = &errString{"not found"}

	_, err := h.builder.Build(t.Context(), request(dockerfileRepository(t, "FROM private-image\n")))

	if failure := wantCode(t, err, sandbox.CodeImageFailed); !strings.Contains(failure.Message, "private-image:latest") {
		t.Errorf("message = %q, want it to name the image", failure.Message)
	}
}

type errString struct{ text string }

func (e *errString) Error() string { return e.text }
