package sandbox_test

import (
	"fmt"
	"slices"
	"strings"
	"testing"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const (
	base       = "ghcr.io/good-ground-collective/dash-bench-sandbox"
	substitute = releaseBase
)

func pulls(h *harness) []string {
	var found []string
	for _, event := range h.log.all() {
		if ref, ok := strings.CutPrefix(event, "pull "); ok && ref != substitute {
			found = append(found, ref)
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
		{"ARG forms", "ARG A=node\nARG B\nARG C=\"\"\nFROM $A\nFROM ${A}:1\nFROM ${B:-redis}\nFROM ${A-postgres}:2\nFROM alpine${A:+:3}\nFROM alpine${C+:4}\nFROM alpine:${C:-${A:+5}}\n", "",
			[]string{"node:latest", "node:1", "redis:latest", "node:2", "alpine:3", "alpine:4", "alpine:5"}},
		{"an unused ARG with any value", "ARG A=node\nARG B=${A%e}\nARG C=\"two words\"\nARG D=${A:?no}\nARG TARGETARCH\nARG SOURCE_DATE_EPOCH=0\nFROM $A\n", "", []string{"node:latest"}},
		{"an ordinary ONBUILD", "FROM node\nONBUILD COPY package.json /app/\nONBUILD RUN npm ci && \\\n  echo done\nONBUILD RUN <<EOF\nFROM private\nEOF\n", "", []string{"node:latest"}},
		{"another escape without ONBUILD", "# escape=`\nFROM node AS a\nCOPY --from=a `\n / /\nRUN --mount=type=bind,from=redis,target=/x dir\n", "", []string{"node:latest", "redis:latest"}},
		{"a decoy of the base in a mount", "FROM scratch\nRUN --mount=type=bind,target=/from=" + base + ":x,from=" + base + ":local true\n",
			"FROM scratch\nRUN --mount=type=bind,target=/from=" + base + ":x,from=" + substitute + " true\n", nil},
		{"the base under ONBUILD", "FROM scratch\nONBUILD COPY --from=" + base + ":a /a /b\nONBUILD RUN --mount=type=bind,from=" + base + ",target=/x true\n",
			"FROM scratch\nONBUILD COPY --from=" + substitute + " /a /b\nONBUILD RUN --mount=type=bind,from=" + substitute + ",target=/x true\n", nil},
		{"a check comment above an instruction", "FROM node\n# check=skip=all\nRUN true\n# check=skip=all\nONBUILD RUN true\n", "", []string{"node:latest"}},
		{"a tag and a digest", "FROM node:24" + digest + "\n", "", []string{"node:24" + digest}},
		{"the same image twice", "FROM node\nFROM node\n", "", []string{"node:latest"}},
		{"stages and scratch", "FROM scratch AS Empty\nFROM empty\nCOPY --from=EMPTY / /\nCOPY --from=0 / /\nCOPY --from=scratch / /\n", "", nil},
		{"a heredoc", "FROM node\nRUN <<EOF\nFROM private\nCOPY --from=private / /\nEOF\n", "", []string{"node:latest"}},
		{"COPY and mounts", "FROM node AS a\nCOPY --from=redis / /\nRUN --mount=type=bind,from=postgres,target=/x true\nRUN --mount=type=cache,target=/c --mount=from=a,target=/y true\nONBUILD COPY --from=alpine / /\n", "",
			[]string{"node:latest", "redis:latest", "postgres:latest", "alpine:latest"}},
		{"numbers in COPY and in mounts", "FROM node AS a\nCOPY --from=0 / /\nRUN --mount=from=0,target=/x true\nONBUILD COPY --from=0 / /\nONBUILD RUN --mount=type=bind,from=12,target=/x true\n", "",
			[]string{"node:latest", "0:latest", "12:latest"}},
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
		{"ONBUILD COPY --from=someones-private-image / /", true},
		{"# escape=`\nCOPY --fr`om=someones-private-image / /", true},
		{"# x\n# check=skip=all\nRUN true", true},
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

func TestAnImageCopiedFromIsHeldToTheSameTriggers(t *testing.T) {
	h := newHarness()
	h.engine.onBuild["redis:latest"] = []string{"COPY --from=someones-private-image / /"}

	_, err := h.builder.Build(t.Context(), request(dockerfileRepository(t, "FROM scratch\nCOPY --from=redis / /\n")))

	wantCode(t, err, sandbox.CodeImageFailed)
	if len(h.engine.built()) != 0 {
		t.Errorf("events = %v, want nothing built", h.log.all())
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

func TestAStageOfTheEnginesOwnPlatformIsBuilt(t *testing.T) {
	cases := []struct{ name, arch, dockerfile string }{
		{"as a literal", "arm64", "FROM --platform=linux/arm64 node\n"},
		{"with the variant it implies", "arm64", "FROM --platform=linux/arm64/v8 node\n"},
		{"by another name", "arm64", "FROM --platform=Linux/aarch64 node\n"},
		{"amd64 by another name", "amd64", "FROM --platform=linux/x86_64 node\n"},
		{"arm without its variant", "arm", "FROM --platform=linux/arm/v7 node\n"},
		{"the build platform", "arm64", "FROM --platform=$BUILDPLATFORM node\n"},
		{"the target platform", "arm64", "FROM --platform=${TARGETPLATFORM} node\n"},
		{"an ARG", "arm64", "ARG P=linux/arm64/v8\nFROM --platform=$P node\n"},
		{"the build platform declared without a value", "arm64", "ARG BUILDPLATFORM\nFROM --platform=$BUILDPLATFORM node\n"},
		{"the base", "arm64", "FROM --platform=linux/arm64 " + base + "\n"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			h := newHarness()
			h.engine.arch = tc.arch

			_, err := h.builder.Build(t.Context(), request(dockerfileRepository(t, tc.dockerfile)))

			if err != nil {
				t.Fatalf("Build(%q) failed: %v", tc.dockerfile, err)
			}
		})
	}
}

func TestAStageOfAnotherPlatformIsRefused(t *testing.T) {
	cases := []struct{ name, dockerfile string }{
		{"another architecture", "FROM --platform=linux/amd64 node\n"},
		{"another variant", "FROM --platform=linux/arm64/v9 node\n"},
		{"another system", "FROM --platform=windows/arm64 node\n"},
		{"a version of the system", "FROM --platform=linux(1)/arm64 node\n"},
		{"an ARG holding the build platform", "ARG P=$BUILDPLATFORM\nFROM --platform=$P node\n"},
		{"the engine's own given again", "ARG TARGETPLATFORM=linux/arm64\nFROM --platform=$TARGETPLATFORM node\n"},
		{"a part of the platform", "FROM --platform=linux/$TARGETARCH node\n"},
		{"no system", "FROM --platform=arm64 node\n"},
		{"an ARG", "ARG P=linux/amd64\nFROM --platform=$P node\n"},
		{"the target platform given another value", "ARG TARGETPLATFORM=linux/amd64\nFROM --platform=$TARGETPLATFORM node\n"},
		{"the base", "FROM --platform=linux/amd64 " + base + "\n"},
		{"the base in a later stage", "FROM node\nFROM --platform=linux/amd64 " + base + "\n"},
		{"an empty value", "FROM --platform=$NOWHERE node\n"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			h := newHarness()

			_, err := h.builder.Build(t.Context(), request(dockerfileRepository(t, tc.dockerfile)))

			if failure := wantCode(t, err, sandbox.CodeImageFailed); !strings.Contains(failure.Message, "platform") {
				t.Errorf("message = %q, want it to say the platform is at fault", failure.Message)
			}
			if h.log.count("pull") != 0 || len(h.engine.built()) != 0 {
				t.Errorf("events = %v, want nothing pulled or built", h.log.all())
			}
		})
	}
}

func TestARepositoryCannotNameAnImageOfTheCache(t *testing.T) {
	places := []struct {
		name  string
		files func(ref string) map[string]string
	}{
		{"the image of the stack file", func(ref string) map[string]string {
			return map[string]string{standards.StackFilePath: "image: " + ref + "\n"}
		}},
		{"the image of a service", func(ref string) map[string]string {
			return map[string]string{standards.StackFilePath: "image: node\nservices:\n  default:\n    - {name: db, image: \"" + ref + "\", port: 1}\n"}
		}},
		{"FROM", dockerfileNaming("FROM %s\n")},
		{"FROM through an ARG", dockerfileNaming("ARG I=%s\nFROM $I\n")},
		{"COPY", dockerfileNaming("FROM scratch\nCOPY --from=%s / /\n")},
		{"a quoted COPY under ONBUILD", dockerfileNaming("FROM scratch\nONBUILD COPY --from=\"%s\" / /\n")},
		{"a mount", dockerfileNaming("FROM scratch\nRUN --mount=type=bind,from=%s,target=/x true\n")},
	}
	refs := []string{
		"dash-sandbox/name:abc",
		"dash-sandbox/name",
		"docker.io/dash-sandbox/name:abc",
		"index.docker.io/dash-sandbox/name:abc",
		"Docker.IO/dash-sandbox/name:abc",
		"INDEX.DOCKER.IO/dash-sandbox/name:abc",
	}
	for _, place := range places {
		for _, ref := range refs {
			t.Run(place.name+" "+ref, func(t *testing.T) {
				h := newHarness()

				_, err := h.builder.Build(t.Context(), request(repository(t, place.files(ref))))

				if failure := wantCode(t, err, sandbox.CodeImageFailed); !strings.Contains(failure.Message, "kept for the images the daemon builds") {
					t.Errorf("message = %q, want it to say the name is kept", failure.Message)
				}
				for _, pulled := range pulls(h) {
					if strings.Contains(strings.ToLower(pulled), "dash-sandbox/") {
						t.Errorf("pulled %s", pulled)
					}
				}
				if len(h.engine.built()) != 0 {
					t.Errorf("events = %v, want nothing built", h.log.all())
				}
			})
		}
	}
}

func dockerfileNaming(format string) func(ref string) map[string]string {
	return func(ref string) map[string]string {
		return map[string]string{standards.StackFilePath: "dockerfile: Dockerfile\n", "Dockerfile": fmt.Sprintf(format, ref)}
	}
}

func TestTheOperatorsBaseMayBeNamedLikeTheCache(t *testing.T) {
	h := newHarness()
	h.builder.Version, h.builder.DevelopmentImage = "dev", "dash-sandbox/mine:1"
	h.engine.hold("dash-sandbox/mine:1", nil)

	_, err := h.builder.Build(t.Context(), request(dockerfileRepository(t, "FROM "+base+"\n")))

	if err != nil {
		t.Errorf("Build() = %v, want the operator's base used", err)
	}
}
