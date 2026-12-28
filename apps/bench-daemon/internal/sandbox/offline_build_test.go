package sandbox_test

import (
	"strings"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
)

const earlierImage = "sha256:earlier"

// cutOff is the request of a boxed task in a folder an agent has worked in.
func cutOff(dir string) sandbox.Request {
	asked := request(dir)
	asked.Boxed, asked.ReusedFolder = true, true
	return asked
}

func TestOnlyACutOffTasksReusedFolderIsBuiltWithoutANetwork(t *testing.T) {
	cases := map[string]struct {
		change func(*sandbox.Request)
		want   bool
	}{
		"an agent worked in it": {func(*sandbox.Request) {}, true},
		"a fresh folder":        {func(r *sandbox.Request) { r.ReusedFolder = false }, false},
		"the local network":     {func(r *sandbox.Request) { r.LocalNetwork = true }, false},
		"the switch off":        {func(r *sandbox.Request) { r.Boxed = false }, false},
	}
	for name, test := range cases {
		t.Run(name, func(t *testing.T) {
			h := newBoxedHarness()
			asked := cutOff(dockerfileRepository(t, fromBase))
			test.change(&asked)

			if _, err := h.builder.Build(t.Context(), asked); err != nil {
				t.Fatalf("Build() failed: %v", err)
			}

			if got := h.engine.built()[0].options.NoNetwork; got != test.want {
				t.Errorf("NoNetwork = %t, want %t", got, test.want)
			}
		})
	}
}

func TestAChangedDockerfileOfACutOffTaskKeepsTheEarlierImage(t *testing.T) {
	h := newBoxedHarness()
	h.engine.hold(earlierImage, nil)
	asked := cutOff(dockerfileRepository(t, fromBase+"RUN changed\n"))
	asked.EarlierImage = earlierImage
	id := h.engine.images[earlierImage].ID

	stack, err := h.builder.Build(t.Context(), asked)
	if err != nil {
		t.Fatalf("Build() failed: %v", err)
	}

	if len(h.engine.built()) != 0 || !stack.KeptImage || stack.Image != id {
		t.Errorf("builds = %d, stack image %s (kept %t), want the earlier %s and no build", len(h.engine.built()), stack.Image, stack.KeptImage, id)
	}
	if h.log.count("record run image "+id) != 1 {
		t.Errorf("events = %v, want the image recorded again", h.log.all())
	}
}

func TestAnEarlierImageThatIsGoneMeansABuildWithoutANetwork(t *testing.T) {
	h := newBoxedHarness()
	asked := cutOff(dockerfileRepository(t, fromBase))
	asked.EarlierImage = "sha256:gone"

	stack, err := h.builder.Build(t.Context(), asked)
	if err != nil {
		t.Fatalf("Build() failed: %v", err)
	}

	if builds := h.engine.built(); len(builds) != 1 || !builds[0].options.NoNetwork || stack.KeptImage {
		t.Errorf("builds = %d, kept = %t, want one build without a network", len(builds), stack.KeptImage)
	}
}

func TestABuildWithoutANetworkRefusesAnAddThatCouldFetch(t *testing.T) {
	refused := []string{
		"ADD http://192.0.2.1/x /x",
		"ADD https://example.com/x /x",
		"ADD git@example.com:owner/repo.git /x",
		"ADD $URL /x",
		`ADD h\ttp://192.0.2.1/x /x`,
		`ADD h""ttp://192.0.2.1/x /x`,
		`ADD ["http://192.0.2.1/x", "/x"]`,
		"ADD here http://192.0.2.1/x /x/",
		"ONBUILD ADD http://192.0.2.1/x /x",
	}
	for _, line := range refused {
		h := newBoxedHarness()

		_, err := h.builder.Build(t.Context(), cutOff(dockerfileRepository(t, fromBase+line+"\n")))

		if failure := wantCode(t, err, sandbox.CodeImageFailed); !strings.Contains(failure.Message, "without a network") {
			t.Errorf("%s: message = %q, want it to say why", line, failure.Message)
		}
		if len(h.engine.built()) != 0 {
			t.Errorf("%s: it was built", line)
		}
	}
}

func TestABuildWithoutANetworkAddsFilesOfTheRepository(t *testing.T) {
	h := newBoxedHarness()
	dockerfile := fromBase + "ADD --link a/*.tar.gz b_c /x/\nADD <<EOF /y\nhttp://192.0.2.1\nEOF\n"

	if _, err := h.builder.Build(t.Context(), cutOff(dockerfileRepository(t, dockerfile))); err != nil {
		t.Fatalf("Build() failed: %v", err)
	}
}

func TestABuildWithoutANetworkRefusesAnImageWhoseTriggersFetch(t *testing.T) {
	h := newBoxedHarness()
	h.engine.onBuild = map[string][]string{"alpine:3": {"ADD http://192.0.2.1/x /x"}}

	_, err := h.builder.Build(t.Context(), cutOff(dockerfileRepository(t, "FROM alpine:3\n")))

	wantCode(t, err, sandbox.CodeImageFailed)
	if len(h.engine.built()) != 0 {
		t.Error("it was built")
	}
}
