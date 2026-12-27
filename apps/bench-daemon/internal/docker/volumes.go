package docker

import (
	"context"
	"net/http"
)

// VolumeSpec is a named volume to create.
type VolumeSpec struct {
	Name   string
	Labels map[string]string
}

// CreateVolume creates a volume. The engine answers success for a name it
// already has, leaving that volume's labels as they were.
func (c *Client) CreateVolume(ctx context.Context, spec VolumeSpec) error {
	const op = "create volume"
	if err := checkName(op, spec.Name); err != nil {
		return err
	}
	body := struct {
		Name   string
		Labels map[string]string `json:",omitempty"`
	}{spec.Name, spec.Labels}
	return c.call(ctx, request{op: op, method: http.MethodPost, path: "/volumes/create", document: body}, nil)
}

// RemoveVolume removes a volume no container uses.
func (c *Client) RemoveVolume(ctx context.Context, name string) error {
	const op = "remove volume"
	path, err := objectPath(op, "volumes", name, "")
	if err != nil {
		return err
	}
	return c.call(ctx, request{op: op, method: http.MethodDelete, path: path}, nil)
}
