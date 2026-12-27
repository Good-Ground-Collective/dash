package sandbox_test

import (
	"archive/tar"
	"bytes"
	"context"
	"crypto/rand"
	"errors"
	"strings"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// plantImage builds an image that exists only on this engine and holds marker
// in the file /marker.
func plantImage(t *testing.T, engine *markedEngine, marker string) string {
	t.Helper()

	var content bytes.Buffer
	archive := tar.NewWriter(&content)
	for name, text := range map[string]string{"Dockerfile": "FROM " + developmentImage + "\nCOPY marker /marker\n", "marker": marker} {
		err := archive.WriteHeader(&tar.Header{Typeflag: tar.TypeReg, Name: name, Mode: 0o644, Size: int64(len(text))})
		if err != nil {
			t.Fatal(err)
		}
		if _, err := archive.Write([]byte(text)); err != nil {
			t.Fatal(err)
		}
	}
	if err := archive.Close(); err != nil {
		t.Fatal(err)
	}

	ref := engine.rename("planted:" + strings.ToLower(marker))
	if _, err := engine.BuildImage(t.Context(), docker.BuildOptions{Context: &content, Tags: []string{ref}}); err != nil {
		t.Fatalf("plant an image: %v", err)
	}
	return ref
}

// holdsMarker says whether a container of the image finds marker in the file
// /marker.
func holdsMarker(t *testing.T, engine *markedEngine, image, marker string) bool {
	t.Helper()

	script := `const fs = require('node:fs'); process.exit(fs.existsSync('/marker') && fs.readFileSync('/marker', 'utf8') === process.argv[1] ? 0 : 7);`
	created, err := engine.CreateContainer(t.Context(), docker.ContainerSpec{
		Name: "look-" + rand.Text(), Image: image, Entrypoint: []string{"node"}, Command: []string{"-e", script, marker},
	})
	if err != nil {
		t.Fatalf("create a container of %s: %v", image, err)
	}
	if err := engine.StartContainer(t.Context(), created.ID); err != nil {
		t.Fatalf("start a container of %s: %v", image, err)
	}
	code, err := engine.WaitContainer(t.Context(), created.ID)
	if err != nil || (code != 0 && code != 7) {
		t.Fatalf("look for the marker in %s: exit %d, %v", image, code, err)
	}
	return code == 0
}

func TestALocalImageIsNotReadThroughOnbuildAgainstARealEngine(t *testing.T) {
	cases := []struct{ name, trigger string }{
		{"by a COPY", "COPY --fr\\om=PLANTED /marker /marker"},
		{"by a mount", "RUN --mo\\unt=type=bind,from=PLANTED,target=/planted cp /planted/marker /marker"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			engine, _ := realEngine(t)
			marker := rand.Text()
			planted := plantImage(t, engine, marker)
			if !holdsMarker(t, engine, planted, marker) {
				t.Fatalf("%s does not hold the marker, so the test could not see it copied", planted)
			}
			trigger := strings.ReplaceAll(tc.trigger, "PLANTED", planted)
			builder := &sandbox.Builder{
				Engine:           engine,
				Records:          &fakeRecorder{log: &journal{}},
				Caps:             func() (sandbox.Caps, error) { return sandbox.Caps{CPUs: 1, MemoryBytes: 512 << 20, PIDs: 256}, nil },
				Version:          "dev",
				DevelopmentImage: developmentImage,
			}
			dir := repository(t, map[string]string{
				standards.StackFilePath: "dockerfile: Dockerfile\n",
				"Dockerfile":            "# escape=`\nFROM " + base + " AS first\nONBUILD " + trigger + "\nFROM first\n",
			})

			stack, err := builder.Build(t.Context(), sandbox.Request{TaskID: engine.mark + "-planted", ClaimID: "claim-1", Repository: "dash-test/planted", Dir: dir})

			if err == nil {
				t.Errorf("Build() made the image %s, want it refused", stack.Image)
				t.Cleanup(func() { _ = stack.Remove(context.Background()) })
			} else {
				wantCode(t, err, sandbox.CodeImageFailed)
			}
			for _, tag := range engine.tags {
				if tag == planted {
					continue
				}
				switch _, err := engine.Client.InspectImage(t.Context(), tag); {
				case errors.Is(err, docker.ErrNotFound):
				case err != nil:
					t.Errorf("look for %s: %v", tag, err)
				case holdsMarker(t, engine, tag, marker):
					t.Errorf("the image %s holds the marker of the local image %s", tag, planted)
				}
			}
		})
	}
}
