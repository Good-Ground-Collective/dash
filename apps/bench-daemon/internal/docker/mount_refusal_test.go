package docker_test

import (
	"encoding/json"
	"errors"
	"net/http"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
)

func TestClientTellsARefusedMountFromOtherRefusals(t *testing.T) {
	cases := map[string]struct {
		status  int
		message string
		mount   bool
	}{
		"a missing source":             {400, `invalid mount config for type "bind": bind source path does not exist: /shared/folder`, true},
		"an unreadable source":         {400, `invalid mount config for type "bind": stat /shared/folder: permission denied`, true},
		"an unshared path":             {500, "Mounts denied: the path /shared is not shared from the host", true},
		"a mount at start":             {500, `OCI runtime create failed: error mounting "/shared" to rootfs: permission denied`, true},
		"only an invalid mount config": {400, `invalid mount config for type "bind": field Source must not be empty`, true},
		"only a missing bind source":   {400, "bind source path does not exist: /shared/folder", true},
		"only a mount source":          {500, "error while creating mount source path '/shared/folder': permission denied", true},
		"a full disk":                  {500, "no space left on device", false},
		"a taken name":                 {409, "the container name is already in use", false},
	}
	for name, test := range cases {
		t.Run(name, func(t *testing.T) {
			client := fakeEngine(t, func(w http.ResponseWriter, _ *http.Request) {
				w.WriteHeader(test.status)
				_ = json.NewEncoder(w).Encode(map[string]string{"message": test.message})
			})

			_, err := client.CreateContainer(t.Context(), docker.ContainerSpec{Name: "box", Image: "base"})

			if errors.Is(err, docker.ErrMount) != test.mount {
				t.Errorf("CreateContainer() = %v, want ErrMount %t", err, test.mount)
			}
		})
	}
}
