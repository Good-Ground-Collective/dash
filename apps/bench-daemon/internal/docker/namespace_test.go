package docker

import (
	"encoding/json"
	"errors"
	"strings"
	"testing"

	"github.com/google/go-cmp/cmp"
)

func TestContainerBodyJoinsANamespaceWithoutANetwork(t *testing.T) {
	id := strings.Repeat("a1", 32)
	encoded, err := json.Marshal(ContainerSpec{Name: "runner", Image: "base:1", Namespace: id, Unlogged: true}.body())
	if err != nil {
		t.Fatal(err)
	}
	var sent struct {
		HostConfig struct {
			NetworkMode string
			LogConfig   struct{ Type string }
		}
		NetworkingConfig *json.RawMessage
	}
	if err := json.Unmarshal(encoded, &sent); err != nil {
		t.Fatal(err)
	}

	got := []string{sent.HostConfig.NetworkMode, sent.HostConfig.LogConfig.Type}
	if diff := cmp.Diff([]string{"container:" + id, "none"}, got); diff != "" {
		t.Errorf("network mode and log driver (-want +got):\n%s", diff)
	}
	if sent.NetworkingConfig != nil {
		t.Errorf("networking config = %s, want none", *sent.NetworkingConfig)
	}
}

func TestCreateContainerRefusesAnythingButAnIDToJoin(t *testing.T) {
	id := strings.Repeat("a1", 32)
	specs := map[string]ContainerSpec{
		"the host":              {Namespace: "host"},
		"a name":                {Namespace: "dash-task-1"},
		"a short ID":            {Namespace: id[:12]},
		"a prefixed ID":         {Namespace: "container:" + id},
		"an ID and a network":   {Namespace: id, Network: "dash-task-1"},
		"an ID and an alias":    {Namespace: id, Aliases: []string{"postgres"}},
		"an ID with more after": {Namespace: id + " host"},
	}
	for name, spec := range specs {
		t.Run(name, func(t *testing.T) {
			spec.Name, spec.Image = "runner", "base:1"

			_, err := New(Sockets{}).CreateContainer(t.Context(), spec)

			if !errors.Is(err, ErrInvalidName) {
				t.Errorf("CreateContainer(%+v) = %v, want %v", spec, err, ErrInvalidName)
			}
		})
	}
}
