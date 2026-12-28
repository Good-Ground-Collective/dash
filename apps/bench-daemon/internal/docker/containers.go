package docker

import (
	"context"
	"errors"
	"net/http"
	"net/url"
	"strings"
	"time"
)

// ContainerSpec is a container to create. It is never restarted by the engine
// and has no TTY.
type ContainerSpec struct {
	Name  string
	Image string
	// Command and Entrypoint replace the image's when set.
	Command    []string
	Entrypoint []string
	// Env holds NAME=value entries.
	Env        []string
	User       string
	WorkingDir string
	Labels     map[string]string
	// OpenStdin keeps stdin open for one attached Stream, whose CloseStdin or
	// Close ends the program's input.
	OpenStdin bool
	// Network is the network the container joins, under Aliases.
	Network string
	Aliases []string
	Mounts  []Mount
	Limits  Limits
	Health  *HealthCheck
	// CapAdd names the capabilities the container keeps. Every container
	// drops all others, may not gain privileges and runs under an init
	// process.
	CapAdd []string
	// Namespace is the full ID the engine gave a container whose network
	// namespace this one joins, in place of a network of its own. It takes no
	// Network and no Aliases.
	Namespace string
	// Unlogged keeps the engine from storing what the container prints, which
	// an attached Stream still gets.
	Unlogged bool
}

// MountType is what a Mount's source names.
type MountType string

const (
	// BindMount mounts a path of this machine, which must exist.
	BindMount MountType = "bind"
	// VolumeMount mounts a volume, or an anonymous one when Source is empty.
	VolumeMount MountType = "volume"
)

// Mount is one thing mounted into a container.
type Mount struct {
	Type     MountType
	Source   string `json:",omitempty"`
	Target   string
	ReadOnly bool `json:",omitempty"`
}

// Limits caps what a container uses. A zero field sets no cap. A memory cap
// counts swap too, so swap cannot extend it.
type Limits struct {
	NanoCPUs    int64
	MemoryBytes int64
	PIDs        int64
}

// HealthCheck is how the engine tells whether a container is healthy.
type HealthCheck struct {
	// Test is the engine's form, such as {"CMD", "pg_isready"}.
	Test        []string      `json:",omitempty"`
	Interval    time.Duration `json:",omitempty"`
	Timeout     time.Duration `json:",omitempty"`
	StartPeriod time.Duration `json:",omitempty"`
	Retries     int           `json:",omitempty"`
}

// Created is a new container. Warnings is how the engine says a limit was not
// applied.
type Created struct {
	ID       string `json:"Id"`
	Warnings []string
}

// trimSlash drops the slash the engine writes before a container's name, which
// no call here takes.
func trimSlash(name string) string {
	return strings.TrimPrefix(name, "/")
}

// Container is the state of a container.
type Container struct {
	ID      string
	Name    string
	Labels  map[string]string
	Status  string
	Running bool
	// ExitCode means something once the container has exited.
	ExitCode  int
	OOMKilled bool
	// Health is "starting", "healthy" or "unhealthy", or empty when the
	// container has no health check.
	Health string
}

// ContainerSummary is a container as a list gives it.
type ContainerSummary struct {
	ID     string `json:"Id"`
	Names  []string
	Image  string
	State  string
	Labels map[string]string
}

type hostConfig struct {
	RestartPolicy struct{ Name string }
	Mounts        []Mount `json:",omitempty"`
	NanoCPUs      int64   `json:"NanoCpus,omitempty"`
	Memory        int64   `json:",omitempty"`
	MemorySwap    int64   `json:",omitempty"`
	PidsLimit     int64   `json:",omitempty"`
	NetworkMode   string  `json:",omitempty"`
	CapDrop       []string
	CapAdd        []string `json:",omitempty"`
	SecurityOpt   []string
	Init          bool
	LogConfig     *logConfig `json:",omitempty"`
}

type logConfig struct{ Type string }

type endpoint struct {
	Aliases []string `json:",omitempty"`
}

type networkingConfig struct {
	EndpointsConfig map[string]endpoint
}

type createBody struct {
	Image            string
	Cmd              []string          `json:",omitempty"`
	Entrypoint       []string          `json:",omitempty"`
	Env              []string          `json:",omitempty"`
	User             string            `json:",omitempty"`
	WorkingDir       string            `json:",omitempty"`
	Labels           map[string]string `json:",omitempty"`
	OpenStdin        bool
	StdinOnce        bool
	AttachStdin      bool
	AttachStdout     bool
	AttachStderr     bool
	Tty              bool
	Healthcheck      *HealthCheck `json:",omitempty"`
	HostConfig       hostConfig
	NetworkingConfig *networkingConfig `json:",omitempty"`
}

func (s ContainerSpec) body() createBody {
	body := createBody{
		Image: s.Image, Cmd: s.Command, Entrypoint: s.Entrypoint, Env: s.Env,
		User: s.User, WorkingDir: s.WorkingDir, Labels: s.Labels,
		OpenStdin: s.OpenStdin, StdinOnce: s.OpenStdin, AttachStdin: s.OpenStdin,
		AttachStdout: true, AttachStderr: true, Healthcheck: s.Health,
		HostConfig: hostConfig{
			Mounts: s.Mounts, NanoCPUs: s.Limits.NanoCPUs, Memory: s.Limits.MemoryBytes,
			MemorySwap: s.Limits.MemoryBytes, PidsLimit: s.Limits.PIDs, NetworkMode: s.Network,
			CapDrop: []string{"ALL"}, CapAdd: s.CapAdd, SecurityOpt: []string{"no-new-privileges"}, Init: true,
		},
	}
	body.HostConfig.RestartPolicy.Name = "no"
	if s.Unlogged {
		body.HostConfig.LogConfig = &logConfig{Type: "none"}
	}
	if s.Namespace != "" {
		body.HostConfig.NetworkMode = "container:" + s.Namespace
	}
	if s.Network != "" {
		body.NetworkingConfig = &networkingConfig{EndpointsConfig: map[string]endpoint{s.Network: {Aliases: s.Aliases}}}
	}
	return body
}

// CreateContainer creates a container without starting it.
func (c *Client) CreateContainer(ctx context.Context, spec ContainerSpec) (Created, error) {
	const op = "create container"
	if err := checkName(op, spec.Name); err != nil {
		return Created{}, err
	}
	if err := checkImage(op, spec.Image); err != nil {
		return Created{}, err
	}
	if spec.Network != "" {
		if err := checkName(op, spec.Network); err != nil {
			return Created{}, err
		}
	}
	if err := checkNamespace(op, spec); err != nil {
		return Created{}, err
	}
	var created Created
	entry := c.rememberEnv(spec.Name, environmentValues(spec.Env))
	create := request{
		op: op, method: http.MethodPost, path: "/containers/create", query: url.Values{"name": {spec.Name}},
		document: spec.body(), secrets: c.rememberedValues(),
	}
	if err := c.call(ctx, create, &created); err != nil {
		var failed *Error
		if errors.As(err, &failed) && failed.Status != 0 {
			c.forgetEnv(func(held *rememberedEnv) bool { return held == entry })
		}
		return Created{}, err
	}
	c.identifyEnv(entry, created.ID)
	return created, nil
}

// checkNamespace refuses anything but the full ID of a container as the one
// whose network namespace is joined, and a network or alias beside it, which
// the engine would refuse too.
func checkNamespace(op string, spec ContainerSpec) error {
	if spec.Namespace == "" {
		return nil
	}
	if !containerID.MatchString(spec.Namespace) || spec.Network != "" || len(spec.Aliases) > 0 {
		return &Error{Op: op, Message: "the network namespace to join is not a container's ID alone", causes: []error{ErrInvalidName}}
	}
	return nil
}

// containerRequest is a call about one container.
func (c *Client) containerRequest(op, method, container, action string) (request, error) {
	path, err := objectPath(op, "containers", container, action)
	if err != nil {
		return request{}, err
	}
	return request{op: op, method: method, path: path, secrets: c.rememberedValues()}, nil
}

// StartContainer starts a container, and succeeds for one already running.
func (c *Client) StartContainer(ctx context.Context, container string) error {
	start, err := c.containerRequest("start container", http.MethodPost, container, "/start")
	if err != nil {
		return err
	}
	return c.call(ctx, start, nil)
}

// KillContainer kills a running container. One that is not running is
// ErrConflict.
func (c *Client) KillContainer(ctx context.Context, container string) error {
	kill, err := c.containerRequest("kill container", http.MethodPost, container, "/kill")
	if err != nil {
		return err
	}
	return c.call(ctx, kill, nil)
}

// WaitContainer returns the exit code of a started container once it stops. No
// time limit but ctx's bounds it. A container not yet started counts as
// stopped, so call it after StartContainer.
func (c *Client) WaitContainer(ctx context.Context, container string) (int, error) {
	wait, err := c.containerRequest("wait for container", http.MethodPost, container, "/wait")
	if err != nil {
		return 0, err
	}
	var said struct {
		StatusCode int
		Error      *struct{ Message string }
	}
	if err := c.exchange(ctx, wait, &said); err != nil {
		return 0, err
	}
	if said.Error != nil && said.Error.Message != "" {
		return 0, wait.failure(newScrubber(wait.secrets).message(said.Error.Message))
	}
	return said.StatusCode, nil
}

// InspectContainer answers the state of a container.
func (c *Client) InspectContainer(ctx context.Context, container string) (Container, error) {
	inspect, err := c.containerRequest("inspect container", http.MethodGet, container, "/json")
	if err != nil {
		return Container{}, err
	}
	var said struct {
		ID     string `json:"Id"`
		Name   string
		Config struct{ Labels map[string]string }
		State  struct {
			Status    string
			Running   bool
			ExitCode  int
			OOMKilled bool
			Health    *struct{ Status string }
		}
	}
	if err := c.call(ctx, inspect, &said); err != nil {
		return Container{}, err
	}
	state := Container{
		ID: said.ID, Name: trimSlash(said.Name), Labels: said.Config.Labels, Status: said.State.Status,
		Running: said.State.Running, ExitCode: said.State.ExitCode, OOMKilled: said.State.OOMKilled,
	}
	if said.State.Health != nil {
		state.Health = said.State.Health.Status
	}
	return state, nil
}

// RemoveContainer removes a container, killing it first if it runs, along with
// its anonymous volumes.
func (c *Client) RemoveContainer(ctx context.Context, container string) error {
	remove, err := c.containerRequest("remove container", http.MethodDelete, container, "")
	if err != nil {
		return err
	}
	remove.query = url.Values{"force": {"1"}, "v": {"1"}}
	err = c.call(ctx, remove, nil)
	if err == nil || errors.Is(err, ErrNotFound) {
		c.forgetEnv(func(held *rememberedEnv) bool { return held.name == container || held.id == container })
	}
	return err
}

// ListContainers answers the containers carrying all of labels, running or not.
func (c *Client) ListContainers(ctx context.Context, labels map[string]string) ([]ContainerSummary, error) {
	const op = "list containers"
	query, err := labelQuery(op, labels, nil)
	if err != nil {
		return nil, err
	}
	query.Set("all", "1")
	var containers []ContainerSummary
	list := request{op: op, method: http.MethodGet, path: "/containers/json", query: query, secrets: c.rememberedValues()}
	if err := c.call(ctx, list, &containers); err != nil {
		return nil, err
	}
	for _, listed := range containers {
		for i, name := range listed.Names {
			listed.Names[i] = trimSlash(name)
		}
	}
	return containers, nil
}
