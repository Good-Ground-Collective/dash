package docker

import (
	"cmp"
	"context"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"sync/atomic"
)

// Version is what an engine says it is.
type Version struct {
	// Engine is the engine's own version.
	Engine        string
	APIVersion    string
	MinAPIVersion string
	OS            string
	Arch          string
	KernelVersion string
	// Platform is the product, such as "Docker Desktop 4.30.0 (149282)".
	Platform string
	// Components names what the engine is made of.
	Components []string
}

// CheckAPI answers ErrEngineTooOld or ErrEngineTooNew when the engine does not
// serve the API version a Client speaks.
func (v Version) CheckAPI() error {
	if compareAPIVersions(v.APIVersion, pinnedAPI) < 0 {
		return ErrEngineTooOld
	}
	if v.MinAPIVersion != "" && compareAPIVersions(v.MinAPIVersion, pinnedAPI) > 0 {
		return ErrEngineTooNew
	}
	return nil
}

// compareAPIVersions compares major.minor numbers, so 1.9 comes before 1.44. A
// part that is not a number counts as 0.
func compareAPIVersions(a, b string) int {
	aMajor, aMinor, _ := strings.Cut(a, ".")
	bMajor, bMinor, _ := strings.Cut(b, ".")
	number := func(text string) int {
		value, err := strconv.Atoi(text)
		if err != nil {
			return 0
		}
		return value
	}
	return cmp.Or(cmp.Compare(number(aMajor), number(bMajor)), cmp.Compare(number(aMinor), number(bMinor)))
}

// Info is what an engine says it has to run containers with.
type Info struct {
	// CPUs is how many processors the engine has.
	CPUs int `json:"NCPU"`
}

// Info answers what the engine has to run containers with.
func (c *Client) Info(ctx context.Context) (Info, error) {
	var said Info
	if err := c.call(ctx, request{op: "read the engine info", method: http.MethodGet, path: "/info"}, &said); err != nil {
		return Info{}, err
	}
	return said, nil
}

// Ping answers nil when an engine answers. One that runs out of time makes the
// Client forget the socket it used, so that the next call looks for an engine
// in the usual order.
func (c *Client) Ping(ctx context.Context) error {
	dialed := new(atomic.Pointer[string])
	ping := request{op: "ping", method: http.MethodGet, path: "/_ping", unversioned: true}
	err := c.call(context.WithValue(ctx, dialedKey{}, dialed), ping, nil)
	if path := dialed.Load(); path != nil && errors.Is(err, context.DeadlineExceeded) {
		c.forgetSocket(*path)
	}
	return err
}

// Version answers what the engine says it is, even one too old or too new for
// the other calls.
func (c *Client) Version(ctx context.Context) (Version, error) {
	var said struct {
		Version       string
		APIVersion    string `json:"ApiVersion"`
		MinAPIVersion string
		OS            string `json:"Os"`
		Arch          string
		KernelVersion string
		Platform      struct{ Name string }
		Components    []struct{ Name string }
	}
	err := c.call(ctx, request{op: "read the engine version", method: http.MethodGet, path: "/version", unversioned: true}, &said)
	if err != nil {
		return Version{}, err
	}
	version := Version{
		Engine: said.Version, APIVersion: said.APIVersion, MinAPIVersion: said.MinAPIVersion,
		OS: said.OS, Arch: said.Arch, KernelVersion: said.KernelVersion, Platform: said.Platform.Name,
	}
	for _, component := range said.Components {
		version.Components = append(version.Components, component.Name)
	}
	return version, nil
}
