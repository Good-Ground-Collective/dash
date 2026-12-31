package docker

import (
	"context"
	"errors"
	"io/fs"
	"net"
	"path/filepath"
	"strings"
	"sync/atomic"
)

// SystemSocket is where an engine listens for the whole machine.
const SystemSocket = "/var/run/docker.sock"

// Sockets says where an engine may be listening. A field left empty names no
// socket, so the zero value finds no engine.
type Sockets struct {
	// Env reads DOCKER_HOST, of which only a unix address is used, and
	// XDG_RUNTIME_DIR, where a rootless engine listens.
	Env func(string) string
	// Home holds the sockets of OrbStack and Docker Desktop.
	Home string
	// System is the machine-wide socket, SystemSocket outside tests.
	System string
}

// candidates answers the sockets to try, in order.
func (s Sockets) candidates() []string {
	var paths []string
	env := s.Env
	if env == nil {
		env = func(string) string { return "" }
	}
	if path, ok := strings.CutPrefix(env("DOCKER_HOST"), "unix://"); ok && path != "" {
		paths = append(paths, path)
	}
	if s.System != "" {
		paths = append(paths, s.System)
	}
	if s.Home != "" {
		paths = append(paths,
			filepath.Join(s.Home, ".orbstack", "run", "docker.sock"),
			filepath.Join(s.Home, ".docker", "run", "docker.sock"))
	}
	if runtimeDir := env("XDG_RUNTIME_DIR"); runtimeDir != "" {
		paths = append(paths, filepath.Join(runtimeDir, "docker.sock"))
	}
	return paths
}

// dialedKey is the context key under which a call asks dial for the path of
// the socket its connection used, as an *atomic.Pointer[string].
type dialedKey struct{}

// dial connects to the engine's socket. The candidates are read on every call,
// so an engine that comes up later is found. The socket last connected to is
// tried first, so that one task's calls don't move between two engines. Only a
// Ping that runs out of time forgets it, so a slow call of any other kind, or a
// cancelled one, never moves them.
func (c *Client) dial(ctx context.Context, _, _ string) (net.Conn, error) {
	paths := c.sockets.candidates()
	if used := c.usedSocket(); used != "" {
		paths = append([]string{used}, paths...)
	}

	var dialer net.Dialer
	denied := false
	for _, path := range paths {
		conn, err := dialer.DialContext(ctx, "unix", path)
		if err == nil {
			c.useSocket(path)
			if dialed, ok := ctx.Value(dialedKey{}).(*atomic.Pointer[string]); ok {
				dialed.Store(&path)
			}
			return conn, nil
		}
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		denied = denied || errors.Is(err, fs.ErrPermission)
	}
	if denied {
		return nil, ErrPermissionDenied
	}
	return nil, errNoEngine
}

// Socket is the path of the socket the engine was last connected to, or empty.
func (c *Client) Socket() string { return c.usedSocket() }

func (c *Client) usedSocket() string {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.used
}

func (c *Client) useSocket(path string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.used = path
}

// forgetSocket forgets the socket last connected to, if it is still path.
func (c *Client) forgetSocket(path string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.used == path {
		c.used = ""
	}
}
