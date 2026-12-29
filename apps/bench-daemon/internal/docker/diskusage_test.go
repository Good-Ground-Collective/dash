package docker_test

import (
	"io"
	"net/http"
	"net/url"
	"testing"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
)

func TestDiskUsageAsksForTheKindsAndReadsWhatTheyTake(t *testing.T) {
	var asked *url.URL
	client := fakeEngine(t, func(w http.ResponseWriter, r *http.Request) {
		asked = r.URL
		_, _ = io.WriteString(w, `{"Images":[{"Id":"i1","RepoTags":["a:1"],"Labels":{"k":"v"},"Size":9,"SharedSize":4,"Containers":1,"Created":7}],
"Volumes":[{"Name":"v1","Labels":{"k":"v"},"CreatedAt":"2026-01-02T03:04:05+02:00","UsageData":{"Size":3,"RefCount":2}}],
"BuildCache":[{"Size":5},{"Size":100,"Shared":true}]}`)
	})

	got, err := client.DiskUsage(t.Context(), docker.DiskImages, docker.DiskVolumes, docker.DiskBuildCache)

	if err != nil {
		t.Fatalf("DiskUsage() failed: %v", err)
	}
	if asked.Path != "/v1.44/system/df" {
		t.Errorf("path = %s, want /v1.44/system/df", asked.Path)
	}
	if diff := cmp.Diff([]string{"image", "volume", "build-cache"}, asked.Query()["type"]); diff != "" {
		t.Errorf("types asked (-want +got):\n%s", diff)
	}
	image := docker.ImageUsage{ID: "i1", Tags: []string{"a:1"}, Labels: map[string]string{"k": "v"}, Size: 9, SharedSize: 4, Containers: 1, Created: 7}
	if diff := cmp.Diff([]docker.ImageUsage{image}, got.Images); diff != "" {
		t.Errorf("images (-want +got):\n%s", diff)
	}
	if len(got.Volumes) != 1 || got.Volumes[0].Name != "v1" || got.Volumes[0].UsageData.Size != 3 || got.Volumes[0].UsageData.RefCount != 2 || got.Volumes[0].CreatedAt.IsZero() {
		t.Errorf("volumes = %+v", got.Volumes)
	}
	if got.CacheBytes() != 5 {
		t.Errorf("CacheBytes() = %d, want 5, without what is shared with images", got.CacheBytes())
	}
}
