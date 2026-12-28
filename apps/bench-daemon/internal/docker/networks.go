package docker

import (
	"context"
	"net/http"
)

// NetworkSpec is a bridge network to create.
type NetworkSpec struct {
	Name   string
	Labels map[string]string
}

// Network is a network the engine holds.
type Network struct {
	ID     string `json:"Id"`
	Name   string
	Labels map[string]string
}

// CreateNetwork creates a bridge network and answers its ID.
func (c *Client) CreateNetwork(ctx context.Context, spec NetworkSpec) (string, error) {
	const op = "create network"
	if err := checkName(op, spec.Name); err != nil {
		return "", err
	}
	body := struct {
		Name   string
		Driver string
		Labels map[string]string `json:",omitempty"`
	}{spec.Name, "bridge", spec.Labels}
	var said struct {
		ID string `json:"Id"`
	}
	if err := c.call(ctx, request{op: op, method: http.MethodPost, path: "/networks/create", document: body}, &said); err != nil {
		return "", err
	}
	return said.ID, nil
}

// Subnet is one range of addresses of a network, and the address the engine's
// host has in it, either of which the engine may leave empty.
type Subnet struct {
	Subnet  string
	Gateway string
}

// NetworkSubnets answers the ranges of the network's addresses.
func (c *Client) NetworkSubnets(ctx context.Context, network string) ([]Subnet, error) {
	const op = "inspect network"
	path, err := objectPath(op, "networks", network, "")
	if err != nil {
		return nil, err
	}
	var said struct {
		IPAM struct{ Config []Subnet }
	}
	if err := c.call(ctx, request{op: op, method: http.MethodGet, path: path}, &said); err != nil {
		return nil, err
	}
	return said.IPAM.Config, nil
}

// RemoveNetwork removes a network by name or ID.
func (c *Client) RemoveNetwork(ctx context.Context, network string) error {
	const op = "remove network"
	path, err := objectPath(op, "networks", network, "")
	if err != nil {
		return err
	}
	return c.call(ctx, request{op: op, method: http.MethodDelete, path: path}, nil)
}

// ListNetworks answers the networks carrying all of labels.
func (c *Client) ListNetworks(ctx context.Context, labels map[string]string) ([]Network, error) {
	const op = "list networks"
	query, err := labelQuery(op, labels, nil)
	if err != nil {
		return nil, err
	}
	var networks []Network
	if err := c.call(ctx, request{op: op, method: http.MethodGet, path: "/networks", query: query}, &networks); err != nil {
		return nil, err
	}
	return networks, nil
}
