package sandbox_test

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/settings"
)

const (
	otherBench = "BBBBBBBBBBBBBBBBBBBBBBBBBB"
	baseName   = "ghcr.io/good-ground-collective/dash-bench-sandbox:bench-daemon-v"
)

// diskEngine is an engine that only holds what takes disk, and notes what is
// removed.
type diskEngine struct {
	docker.Engine

	images []docker.ImageUsage
	// layers are the layers of the images that share some, by image ID. Any
	// other image has one of its own.
	layers map[string][]layer
	// steps answers the history of an image in place of its layers' sizes.
	steps map[string][]int64
	// histories counts the histories read.
	histories int
	volumes   []docker.VolumeUsage
	cache     int64

	// inspected changes the tags an image has when it is looked at again.
	inspected map[string][]string
	// measuring and looking run when the images are measured and one is looked at.
	measuring func()
	looking   func()
	removed   []string
	trims     []docker.CacheLimits
}

// layer is a layer of an image, the lowest of which comes first.
type layer struct {
	name string
	size int64
}

func (e *diskEngine) layersOf(image docker.ImageUsage) []layer {
	if layers, ok := e.layers[image.ID]; ok {
		return layers
	}
	return []layer{{image.ID, image.Size}}
}

func (e *diskEngine) ImageHistory(_ context.Context, id string) ([]int64, error) {
	e.histories++
	if steps, ok := e.steps[id]; ok {
		return slices.Clone(steps), nil
	}
	for _, image := range e.images {
		if image.ID == id {
			var steps []int64
			for _, layer := range e.layersOf(image) {
				steps = append(steps, layer.size, 0)
			}
			slices.Reverse(steps)
			return steps, nil
		}
	}
	return nil, docker.ErrNotFound
}

func (e *diskEngine) DiskUsage(_ context.Context, kinds ...docker.DiskKind) (docker.DiskUsage, error) {
	var usage docker.DiskUsage
	switch kinds[0] {
	case docker.DiskImages:
		if e.measuring != nil {
			e.measuring()
		}
		usage.Images = slices.Clone(e.images)
	case docker.DiskVolumes:
		usage.Volumes = slices.Clone(e.volumes)
	default:
		content, err := json.Marshal(map[string]any{"BuildCache": []map[string]any{{"Size": e.cache}, {"Size": int64(1000), "Shared": true}}})
		if err != nil {
			return usage, err
		}
		return usage, json.Unmarshal(content, &usage)
	}
	return usage, nil
}

func (e *diskEngine) InspectImage(_ context.Context, id string) (docker.Image, error) {
	if e.looking != nil {
		e.looking()
	}
	for _, image := range e.images {
		if image.ID == id {
			held := docker.Image{ID: id, Tags: image.Tags, Labels: image.Labels}
			if tags, ok := e.inspected[id]; ok {
				held.Tags = tags
			}
			for _, layer := range e.layersOf(image) {
				held.Layers = append(held.Layers, layer.name)
			}
			return held, nil
		}
	}
	return docker.Image{}, docker.ErrNotFound
}

func (e *diskEngine) RemoveImage(_ context.Context, ref string) error {
	e.removed = append(e.removed, ref)
	e.images = slices.DeleteFunc(e.images, func(image docker.ImageUsage) bool { return slices.Contains(image.Tags, ref) })
	return nil
}

func (e *diskEngine) RemoveVolume(_ context.Context, name string) error {
	e.removed = append(e.removed, name)
	return nil
}

func (e *diskEngine) PruneBuildCache(_ context.Context, limits docker.CacheLimits) (int64, error) {
	e.trims = append(e.trims, limits)
	return 0, nil
}

func builtImage(id, tag, bench string, created int64) docker.ImageUsage {
	return docker.ImageUsage{
		ID: id, Tags: []string{tag}, Size: 10, Created: created,
		Labels: map[string]string{sandbox.LabelBenchDaemon: "1", sandbox.LabelBenchImage: bench},
	}
}

func keeping(ids ...string) sandbox.Kept {
	return func(context.Context) ([]string, error) { return ids, nil }
}

func TestPruneLeavesTheImageOfAChatSuspendedWhileItRuns(t *testing.T) {
	for _, when := range []string{"as the images are measured", "as the image is looked at again"} {
		t.Run(when, func(t *testing.T) {
			var ran []string
			suspend := func() { ran = []string{"suspended"} }
			engine := &diskEngine{images: []docker.ImageUsage{builtImage("suspended", "dash-sandbox/a:1", myBench, 1)}}
			if when == "as the images are measured" {
				engine.measuring = suspend
			} else {
				engine.looking = suspend
			}
			builder := pruner(t, engine, sandbox.DiskLimits{ImageBytes: 2, StoreBytes: 1}, "")

			err := builder.Prune(t.Context(), func(context.Context) ([]string, error) { return ran, nil })

			if err != nil || len(engine.removed) != 0 {
				t.Errorf("Prune() = %v having removed %v, want the chat's image kept", err, engine.removed)
			}
		})
	}
}

func TestPruneRemovesNoImageWhenWhichStayCannotBeRead(t *testing.T) {
	engine := &diskEngine{images: []docker.ImageUsage{builtImage("any", "dash-sandbox/a:1", myBench, 1)}}
	builder := pruner(t, engine, sandbox.DiskLimits{ImageBytes: 2, StoreBytes: 1}, "")

	err := builder.Prune(t.Context(), func(context.Context) ([]string, error) { return nil, errors.New("the ledger is damaged") })

	if err == nil || len(engine.removed) != 0 {
		t.Errorf("Prune() = %v having removed %v, want an error and nothing removed", err, engine.removed)
	}
}

func pruner(t *testing.T, engine *diskEngine, limits sandbox.DiskLimits, history string) *sandbox.Builder {
	t.Helper()

	path := filepath.Join(t.TempDir(), "history.json")
	if history != "" {
		if err := os.WriteFile(path, []byte(history), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	return &sandbox.Builder{
		Engine: engine, Version: "2.0.0", HistoryPath: path,
		Bench:      func() string { return myBench },
		DiskLimits: func() (sandbox.DiskLimits, error) { return limits, nil },
	}
}

func TestPruneRemovesOnlyImagesThatAreThisBenchsAndNobodyElses(t *testing.T) {
	tagged := builtImage("tagged-by-owner", "dash-sandbox/a:1", myBench, 1)
	tagged.Tags = append(tagged.Tags, "mine:latest")
	derived := builtImage("derived-by-owner", "my-app:latest", myBench, 1)
	dangling := builtImage("untagged", "x", myBench, 1)
	dangling.Tags = nil
	used := builtImage("in-use", "dash-sandbox/a:2", myBench, 1)
	used.Containers = 1
	unknown := builtImage("use-unknown", "dash-sandbox/a:3", myBench, 1)
	unknown.Containers = -1
	unmarked := builtImage("unmarked", "dash-sandbox/a:4", "", 1)
	base := func(version string) docker.ImageUsage {
		return docker.ImageUsage{ID: "base-" + version, Tags: []string{baseName + version}, Size: 10}
	}
	retagged := builtImage("tagged-meanwhile", "dash-sandbox/a:5", myBench, 1)
	engine := &diskEngine{
		inspected: map[string][]string{"tagged-meanwhile": {"dash-sandbox/a:5", "mine:kept"}},
		images: []docker.ImageUsage{
			tagged, derived, dangling, used, unknown, unmarked, retagged,
			builtImage("other-bench", "dash-sandbox/a:6", otherBench, 1),
			builtImage("kept-for-a-chat", "dash-sandbox/a:7", myBench, 1),
			builtImage("mine", "dash-sandbox/a:8", myBench, 1),
			{ID: "owners", Tags: []string{"postgres:18"}, Size: 1000},
			base("1.0.0"), base("1.5.0"), base("2.0.0"), base("3.0.0"),
		},
	}
	history := `{"pulled":["` + baseName + `1.0.0","` + baseName + `2.0.0","` + baseName + `3.0.0"]}`
	builder := pruner(t, engine, sandbox.DiskLimits{ImageBytes: 2, StoreBytes: 1}, history)

	if err := builder.Prune(t.Context(), keeping("kept-for-a-chat")); err != nil {
		t.Fatalf("Prune() failed: %v", err)
	}

	slices.Sort(engine.removed)
	if diff := cmp.Diff([]string{"dash-sandbox/a:8", baseName + "1.0.0"}, engine.removed); diff != "" {
		t.Errorf("removed (-want +got):\n%s", diff)
	}
}

func TestPruneRemovesTheLeastRecentlyUsedImagesUntilTheRestAreWithinTheirHalf(t *testing.T) {
	engine := &diskEngine{images: []docker.ImageUsage{
		builtImage("new", "dash-sandbox/a:new", myBench, 1),
		builtImage("old", "dash-sandbox/a:old", myBench, 2),
		builtImage("middle", "dash-sandbox/a:middle", myBench, 3),
	}}
	history := `{"used":{"new":"2030-01-01T00:00:00Z","old":"1970-01-02T00:00:00Z","middle":"2020-01-01T00:00:00Z"}}`
	builder := pruner(t, engine, sandbox.DiskLimits{ImageBytes: 30, StoreBytes: 1}, history)

	if err := builder.Prune(t.Context(), keeping()); err != nil {
		t.Fatalf("Prune() failed: %v", err)
	}

	if diff := cmp.Diff([]string{"dash-sandbox/a:old", "dash-sandbox/a:middle"}, engine.removed); diff != "" {
		t.Errorf("removed (-want +got):\n%s", diff)
	}
}

func TestPruneTrimsTheBuildCacheOnlyWhenItIsOverItsHalf(t *testing.T) {
	for _, test := range []struct {
		cache int64
		want  []docker.CacheLimits
	}{
		{cache: 50},
		{cache: 51, want: []docker.CacheLimits{{KeepBytes: 50, MinUnused: time.Hour}}},
	} {
		engine := &diskEngine{cache: test.cache}

		if err := pruner(t, engine, sandbox.DiskLimits{ImageBytes: 100, StoreBytes: 1}, "").Prune(t.Context(), keeping()); err != nil {
			t.Fatalf("Prune() failed: %v", err)
		}

		if diff := cmp.Diff(test.want, engine.trims); diff != "" {
			t.Errorf("trims with %d bytes of cache (-want +got):\n%s", test.cache, diff)
		}
	}
}

func store(name, bench string, size, users int64, created int) docker.VolumeUsage {
	volume := docker.VolumeUsage{Name: name, CreatedAt: time.Unix(int64(created), 0), Labels: map[string]string{sandbox.LabelBench: bench}}
	volume.UsageData.Size, volume.UsageData.RefCount = size, users
	return volume
}

func TestPruneRemovesThisBenchsStoresLeastRecentlyUsedUntilTheyAreWithinTheLimit(t *testing.T) {
	engine := &diskEngine{volumes: []docker.VolumeUsage{
		store("dash-pnpm-store-used-now", myBench, 10, 0, 1),
		store("dash-pnpm-store-in-use", myBench, 10, 1, 2),
		store("dash-pnpm-store-oldest", myBench, 10, 0, 3),
		store("dash-pnpm-store-older", myBench, 10, 0, 4),
		store("dash-pnpm-store-newer", myBench, 10, 0, 5),
		store("dash-pnpm-store-theirs", otherBench, 100, 0, 1),
		store("dash-pnpm-store-unmarked", "", 100, 0, 1),
		store("owners-volume", myBench, 100, 0, 1),
	}}
	history := `{"used":{"dash-pnpm-store-used-now":"2030-01-01T00:00:00Z"}}`

	if err := pruner(t, engine, sandbox.DiskLimits{ImageBytes: 2, StoreBytes: 30}, history).Prune(t.Context(), keeping()); err != nil {
		t.Fatalf("Prune() failed: %v", err)
	}

	if diff := cmp.Diff([]string{"dash-pnpm-store-oldest", "dash-pnpm-store-older"}, engine.removed); diff != "" {
		t.Errorf("removed (-want +got):\n%s", diff)
	}
}

func TestPruneWithNoBenchValueOrNoReadableLimitsRemovesNothingOfTheBenchs(t *testing.T) {
	engine := &diskEngine{
		images:  []docker.ImageUsage{builtImage("blank", "dash-sandbox/a:1", "", 1)},
		volumes: []docker.VolumeUsage{store("dash-pnpm-store-blank", "", 100, 0, 1)},
		cache:   100,
	}
	builder := pruner(t, engine, sandbox.DiskLimits{ImageBytes: 2, StoreBytes: 1}, "")
	builder.Bench = func() string { return "" }
	if err := builder.Prune(t.Context(), keeping()); err != nil || len(engine.removed) != 0 {
		t.Errorf("Prune() = %v having removed %v, want nothing removed", err, engine.removed)
	}

	engine.trims = nil
	builder.DiskLimits = func() (sandbox.DiskLimits, error) { return sandbox.DiskLimits{}, errors.New("unreadable") }
	if err := builder.Prune(t.Context(), keeping()); err == nil || len(engine.trims) != 0 || len(engine.removed) != 0 {
		t.Errorf("Prune() = %v having trimmed %v, want an error and nothing done", err, engine.trims)
	}
}

func TestPruneLeavesTheStoreOfAStackUntilItIsRemoved(t *testing.T) {
	h := benchHarness()
	stack, err := h.builder.Build(t.Context(), sandbox.Request{TaskID: taskID, ClaimID: "claim-1", Repository: "Owner/Name", Dir: repository(t, nil), Boxed: true, LocalNetwork: true})
	if err != nil {
		t.Fatalf("Build() failed: %v", err)
	}
	name := h.log.after("create volume ")
	disk := &diskEngine{volumes: []docker.VolumeUsage{store(name, myBench, 10, 0, 1)}}
	h.builder.Engine = diskOver{Engine: h.engine, disk: disk}
	h.builder.DiskLimits = func() (sandbox.DiskLimits, error) { return sandbox.DiskLimits{ImageBytes: 100, StoreBytes: 1}, nil }

	if err := h.builder.Prune(t.Context(), keeping()); err != nil || len(disk.removed) != 0 {
		t.Fatalf("Prune() = %v having removed %v, want the store kept for its stack", err, disk.removed)
	}
	if err := stack.Remove(t.Context()); err != nil {
		t.Fatalf("Remove() failed: %v", err)
	}
	if err := h.builder.Prune(t.Context(), keeping()); err != nil || !slices.Equal(disk.removed, []string{name}) {
		t.Errorf("Prune() = %v having removed %v, want %s", err, disk.removed, name)
	}
}

// diskOver answers what takes disk from disk, and everything else from Engine.
type diskOver struct {
	docker.Engine

	disk *diskEngine
}

func (e diskOver) DiskUsage(ctx context.Context, kinds ...docker.DiskKind) (docker.DiskUsage, error) {
	return e.disk.DiskUsage(ctx, kinds...)
}

func (e diskOver) InspectImage(ctx context.Context, id string) (docker.Image, error) {
	image, err := e.disk.InspectImage(ctx, id)
	if errors.Is(err, docker.ErrNotFound) {
		return e.Engine.InspectImage(ctx, id)
	}
	return image, err
}

func (e diskOver) ImageHistory(ctx context.Context, id string) ([]int64, error) {
	return e.disk.ImageHistory(ctx, id)
}

func (e diskOver) RemoveImage(ctx context.Context, ref string) error {
	return e.disk.RemoveImage(ctx, ref)
}

func (e diskOver) RemoveVolume(ctx context.Context, name string) error {
	return e.disk.RemoveVolume(ctx, name)
}

func TestDiskLimitsHaveDefaultsAndRefuseNothingAtAll(t *testing.T) {
	got, err := sandbox.DiskFrom(settings.SandboxDisk{})
	if err != nil || got != (sandbox.DiskLimits{ImageBytes: 20_000_000_000, StoreBytes: 10_000_000_000}) {
		t.Errorf("DiskFrom() = %+v, %v, want 20 GB and 10 GB", got, err)
	}
	zero := int64(0)
	for _, set := range []settings.SandboxDisk{{SandboxImageCapBytes: &zero}, {SandboxStoreCapBytes: &zero}} {
		if _, err := sandbox.DiskFrom(set); err == nil {
			t.Errorf("DiskFrom(%+v) succeeded, want it refused", set)
		}
	}
}

func TestAPulledReleaseThatWasRemovedIsNotTheDaemonsWhenPulledAgain(t *testing.T) {
	engine := &diskEngine{images: []docker.ImageUsage{{ID: "old", Tags: []string{baseName + "1.0.0"}, Size: 10}}}
	builder := pruner(t, engine, sandbox.DiskLimits{ImageBytes: 2, StoreBytes: 1}, `{"pulled":["`+baseName+`1.0.0"]}`)
	for range 2 {
		if err := builder.Prune(t.Context(), keeping()); err != nil {
			t.Fatalf("Prune() failed: %v", err)
		}
	}

	engine.images = []docker.ImageUsage{{ID: "again", Tags: []string{baseName + "1.0.0"}, Size: 10}}
	if err := builder.Prune(t.Context(), keeping()); err != nil {
		t.Fatalf("Prune() failed: %v", err)
	}

	if diff := cmp.Diff([]string{baseName + "1.0.0"}, engine.removed); diff != "" {
		t.Errorf("removed (-want +got):\n%s", diff)
	}
}

func TestOnlyAReleaseTheDaemonPulledIsKeptAsItsOwn(t *testing.T) {
	h := benchHarness()
	h.builder.HistoryPath = filepath.Join(t.TempDir(), "history.json")

	if err := h.builder.EnsureBase(t.Context()); err != nil {
		t.Fatalf("EnsureBase() failed: %v", err)
	}
	kept, err := os.ReadFile(h.builder.HistoryPath)

	if err != nil || string(kept) != `{"pulled":["`+releaseBase+`"]}` {
		t.Errorf("history = %s, %v, want the release it pulled", kept, err)
	}
}
