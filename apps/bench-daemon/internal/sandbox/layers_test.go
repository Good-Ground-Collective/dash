package sandbox_test

import (
	"fmt"
	"slices"
	"strings"
	"testing"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
)

// layeredEngine holds images of the layers given, each as large as they are
// together. An ID that starts with "release-" is a release of the sandbox image,
// pulled by the bench unless it is the current one, 2.0.0. Any other is an image
// this bench built. One added later was used later.
type layeredEngine struct {
	diskEngine

	pulled []string
}

func (e *layeredEngine) add(id string, layers ...layer) {
	image := builtImage(id, "dash-sandbox/a:"+id, myBench, int64(len(e.images)+1))
	if version, ok := strings.CutPrefix(id, "release-"); ok {
		image.Tags, image.Labels = []string{baseName + version}, nil
		if version != "2.0.0" {
			e.pulled = append(e.pulled, `"`+baseName+version+`"`)
		}
	}
	image.Size = 0
	for _, layer := range layers {
		image.Size += layer.size
	}
	if e.layers == nil {
		e.layers = map[string][]layer{}
	}
	e.images, e.layers[id] = append(e.images, image), layers
}

func (e *layeredEngine) image(id string) *docker.ImageUsage {
	return &e.images[slices.IndexFunc(e.images, func(image docker.ImageUsage) bool { return image.ID == id })]
}

// prune prunes with half of the limit for the images and answers the IDs of
// those removed, in order.
func (e *layeredEngine) prune(t *testing.T, half int64, keep ...string) ([]string, error) {
	t.Helper()

	ids := map[string]string{}
	for _, image := range e.images {
		ids[image.Tags[0]] = image.ID
	}
	history := `{"pulled":[` + strings.Join(e.pulled, ",") + `]}`
	err := pruner(t, &e.diskEngine, sandbox.DiskLimits{ImageBytes: 2 * half, StoreBytes: 1}, history).Prune(t.Context(), keeping(keep...))

	var removed []string
	for _, tag := range e.removed {
		removed = append(removed, ids[tag])
	}
	return removed, err
}

func (e *layeredEngine) wantPruned(t *testing.T, half int64, keep []string, want ...string) {
	t.Helper()

	got, err := e.prune(t, half, keep...)
	if err != nil {
		t.Fatalf("Prune() failed: %v", err)
	}
	if diff := cmp.Diff(want, got); diff != "" {
		t.Errorf("removed with %d bytes for images (-want +got):\n%s", half, diff)
	}
}

func TestPruneCountsTheLayersThatOldReleasesShareWithImagesBuiltOnThem(t *testing.T) {
	const gigabyte = 1_000_000_000
	engine := &layeredEngine{}
	base := func(i int) layer { return layer{fmt.Sprintf("base-%d", i), 3 * gigabyte} }
	for i := range 10 {
		engine.add(fmt.Sprintf("release-1.%d.0", i), base(i))
	}
	for i := range 10 {
		engine.add(fmt.Sprintf("repo-%d", i), base(i), layer{fmt.Sprintf("tools-%d", i), gigabyte / 10})
	}
	for i := range engine.images {
		engine.images[i].SharedSize = 3 * gigabyte
	}

	var want []string
	for i := range 7 {
		want = append(want, fmt.Sprintf("repo-%d", i), fmt.Sprintf("release-1.%d.0", i))
	}
	engine.wantPruned(t, 10*gigabyte, nil, want...)
	if engine.histories != 20 {
		t.Errorf("read %d histories, want one for each of the 20 images", engine.histories)
	}
}

func TestPruneCountsWhatMustStayAndRemovesOnlyWhatFreesSomething(t *testing.T) {
	base, tools := layer{"base", 30}, layer{"tools", 5}
	for _, test := range []struct {
		name  string
		build func(*layeredEngine)
		half  int64
		keep  []string
		want  []string
	}{
		{
			name: "the current sandbox image counts",
			build: func(e *layeredEngine) {
				e.add("release-2.0.0", base)
				e.add("repo", base, tools)
			},
			half: 34, want: []string{"repo"},
		},
		{
			name: "layers shared with the current sandbox image count once",
			build: func(e *layeredEngine) {
				e.add("release-2.0.0", base)
				e.add("repo", base, tools)
			},
			half: 35,
		},
		{
			name: "an old release is left while an image that stays holds its layers",
			build: func(e *layeredEngine) {
				e.add("release-1.0.0", base)
				e.add("chat", base, tools)
				e.add("other", layer{"other", 1})
			},
			half: 1, keep: []string{"chat"}, want: []string{"other"},
		},
		{
			name: "an image its owner also named counts and stays",
			build: func(e *layeredEngine) {
				e.add("named", base)
				e.image("named").Tags = append(e.image("named").Tags, "mine:latest")
				e.add("repo", tools)
			},
			half: 30, want: []string{"repo"},
		},
		{
			name: "images of the same layers go together, before one used later",
			build: func(e *layeredEngine) {
				e.add("twin", base)
				e.add("other-twin", base)
				e.add("later", tools)
			},
			half: 5, want: []string{"twin", "other-twin"},
		},
		{
			name: "one used earlier goes before those that hold a release back",
			build: func(e *layeredEngine) {
				e.add("release-1.0.0", base)
				e.add("other", tools)
				e.add("repo", base, layer{"more", 5})
			},
			half: 35, want: []string{"other"},
		},
		{
			name: "one that adds no layer to an image that stays frees nothing",
			build: func(e *layeredEngine) {
				e.add("release-2.0.0", base)
				e.add("repo", base, layer{"empty", 0})
			},
			half: 1,
		},
		{
			name: "the owner's image on a release does not hide its layers",
			build: func(e *layeredEngine) {
				e.add("release-1.0.0", base)
				e.add("owners", base, tools)
				e.image("owners").Tags = []string{"my-app:latest"}
			},
			half: 29, want: []string{"release-1.0.0"},
		},
	} {
		t.Run(test.name, func(t *testing.T) {
			engine := &layeredEngine{}
			test.build(engine)
			engine.wantPruned(t, test.half, test.keep, test.want...)
		})
	}
}

func TestPruneSizesSharedLayersFromWhatTheEngineSays(t *testing.T) {
	for _, test := range []struct {
		name string
		// a and b are the steps of two images that share all but their last layer.
		a, b         []int64
		layers       int
		sizeA, sizeB int64
		total        int64
		// over is what goes when the limit is a byte less than the total.
		over []string
	}{
		{name: "steps that made no layer", a: []int64{3, 0, 0, 5}, b: []int64{4, 0, 0, 5}, layers: 2, sizeA: 8, sizeB: 9, total: 12, over: []string{"a"}},
		{name: "a layer of no size", a: []int64{3, 0, 0, 5}, b: []int64{4, 0, 0, 5}, layers: 3, sizeA: 8, sizeB: 9, total: 12, over: []string{"a"}},
		{name: "layers also kept packed", a: []int64{3, 5}, b: []int64{4, 5}, layers: 2, sizeA: 16, sizeB: 18, total: 24, over: []string{"a"}},
		{name: "a layer of no size under the others", a: []int64{3, 5, 0}, b: []int64{4, 5, 0}, layers: 3, sizeA: 8, sizeB: 9, total: 12, over: []string{"a"}},
		{name: "a layer of no size on the others", a: []int64{0, 3, 5}, b: []int64{0, 3, 5}, layers: 3, sizeA: 8, sizeB: 8, total: 8, over: []string{"a", "b"}},
	} {
		t.Run(test.name, func(t *testing.T) {
			for half, want := range map[int64][]string{test.total: nil, test.total - 1: test.over} {
				engine := &layeredEngine{}
				var shared []layer
				for i := range test.layers - 1 {
					shared = append(shared, layer{name: fmt.Sprintf("shared-%d", i)})
				}
				engine.add("a", append(slices.Clone(shared), layer{name: "a"})...)
				engine.add("b", append(slices.Clone(shared), layer{name: "b"})...)
				engine.image("a").Size, engine.image("b").Size = test.sizeA, test.sizeB
				engine.steps = map[string][]int64{"a": test.a, "b": test.b}

				engine.wantPruned(t, half, nil, want...)
			}
		})
	}
}

func TestPruneRemovesNoImageWhenLayerSizesAreLeftOut(t *testing.T) {
	for name, leaveOut := range map[string]func(*layeredEngine){
		"a step has no size":  func(e *layeredEngine) { e.steps = map[string][]int64{"release-1.0.0": {-1}} },
		"no step has a size":  func(e *layeredEngine) { e.steps = map[string][]int64{"release-1.0.0": {0}} },
		"there is no history": func(e *layeredEngine) { e.steps = map[string][]int64{"release-1.0.0": nil} },
		"there are no layers": func(e *layeredEngine) {
			e.layers["release-1.0.0"], e.steps = nil, map[string][]int64{"release-1.0.0": {30}}
		},
		"the image has no size":         func(e *layeredEngine) { e.image("release-1.0.0").Size = 0 },
		"the image's size is not known": func(e *layeredEngine) { e.image("release-1.0.0").Size = -1 },
	} {
		t.Run(name, func(t *testing.T) {
			engine := &layeredEngine{}
			engine.add("release-1.0.0", layer{"base", 30})
			engine.add("repo", layer{"other", 40})
			leaveOut(engine)
			engine.cache = 100

			removed, err := engine.prune(t, 35)

			if err == nil || !strings.Contains(err.Error(), "release-1.0.0") || len(removed) != 0 {
				t.Errorf("Prune() = %v having removed %v, want an error that names the image and nothing removed", err, removed)
			}
			if len(engine.trims) != 1 {
				t.Errorf("trimmed the build cache %d times, want once", len(engine.trims))
			}
		})
	}
}

func TestPruneLeavesAnOldReleaseWhileAStackHoldsTheImageBuiltOnIt(t *testing.T) {
	h := benchHarness()
	stack, err := h.builder.Build(t.Context(), sandbox.Request{TaskID: taskID, ClaimID: "claim-1", Repository: "Owner/Name", Dir: repository(t, nil), Boxed: true, LocalNetwork: true})
	if err != nil {
		t.Fatalf("Build() failed: %v", err)
	}
	layers := &layeredEngine{}
	layers.add("twin", layer{"base", 30})
	layers.add(stack.Image, layer{"base", 30})
	h.builder.Engine = diskOver{Engine: h.engine, disk: &layers.diskEngine}
	h.builder.DiskLimits = func() (sandbox.DiskLimits, error) { return sandbox.DiskLimits{ImageBytes: 2, StoreBytes: 1}, nil }

	if err := h.builder.Prune(t.Context(), keeping()); err != nil || len(layers.removed) != 0 {
		t.Fatalf("Prune() = %v having removed %v, want nothing removed, since that frees nothing", err, layers.removed)
	}
	if err := stack.Remove(t.Context()); err != nil {
		t.Fatalf("Remove() failed: %v", err)
	}
	if err := h.builder.Prune(t.Context(), keeping()); err != nil || len(layers.removed) != 2 {
		t.Errorf("Prune() = %v having removed %v, want both images", err, layers.removed)
	}
}

func TestPruneReadsNoLayersWhileTheImagesAreWithinTheirHalf(t *testing.T) {
	engine := &layeredEngine{}
	engine.add("repo", layer{"base", 30})
	engine.wantPruned(t, 30, nil)
	if engine.histories != 0 {
		t.Errorf("read %d histories, want none", engine.histories)
	}
}
