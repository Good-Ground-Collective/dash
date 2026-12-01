package heartbeats_test

import (
	"encoding/json"
	"os"
	"testing"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/heartbeats"
)

func TestServiceMarkerNamesTheServiceFileAndIsRemovedOnClear(t *testing.T) {
	dir := heartbeats.Dir{Root: t.TempDir()}

	if err := dir.MarkServiceInstalled("/home/bench/.config/systemd/user/bench-daemon.service"); err != nil {
		t.Fatalf("MarkServiceInstalled() failed: %v", err)
	}
	raw, err := os.ReadFile(dir.ServiceMarker())
	if err != nil {
		t.Fatal(err)
	}
	var got map[string]string
	if err := json.Unmarshal(raw, &got); err != nil {
		t.Fatalf("marker %s is not JSON: %v", raw, err)
	}
	want := map[string]string{"serviceUnit": "/home/bench/.config/systemd/user/bench-daemon.service"}
	if diff := cmp.Diff(want, got); diff != "" {
		t.Errorf("marker differs from what the hooks read (-want +got):\n%s", diff)
	}

	if err := dir.ClearServiceMarker(); err != nil {
		t.Fatalf("ClearServiceMarker() failed: %v", err)
	}
	if _, err := os.Stat(dir.ServiceMarker()); !os.IsNotExist(err) {
		t.Errorf("marker after clear: %v, want it removed", err)
	}
	if err := dir.ClearServiceMarker(); err != nil {
		t.Errorf("ClearServiceMarker() with no marker = %v, want nil", err)
	}
}
