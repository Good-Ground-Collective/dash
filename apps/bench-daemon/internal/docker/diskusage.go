package docker

import (
	"context"
	"net/http"
	"net/url"
	"time"
)

const maxDiskUsageBytes = 64 << 20

// DiskKind is a kind of thing the engine can be asked the size of.
type DiskKind string

const (
	// DiskImages asks for the images.
	DiskImages DiskKind = "image"
	// DiskVolumes asks for the volumes.
	DiskVolumes DiskKind = "volume"
	// DiskBuildCache asks for the build cache.
	DiskBuildCache DiskKind = "build-cache"
)

// ImageUsage is an image and the room it takes. Size counts every layer of the
// image, SharedSize those of them other images have too, and Containers the
// containers made from it, running or not. A negative number is one the engine
// did not work out.
type ImageUsage struct {
	ID         string   `json:"Id"`
	Tags       []string `json:"RepoTags"`
	Labels     map[string]string
	Size       int64
	SharedSize int64
	Containers int64
	// Created is when the image was built, in seconds since 1970.
	Created int64
}

// VolumeUsage is a volume and the room it takes.
type VolumeUsage struct {
	Name      string
	Labels    map[string]string
	CreatedAt time.Time
	UsageData struct {
		// Size is in bytes and RefCount the containers that use the volume,
		// each negative when the engine did not work it out.
		Size     int64
		RefCount int64
	}
}

// DiskUsage is the room what the engine holds takes.
type DiskUsage struct {
	Images     []ImageUsage
	Volumes    []VolumeUsage
	BuildCache []struct {
		Size   int64
		Shared bool
	}
}

// CacheBytes is the room the build cache takes, leaving out what it shares with
// images.
func (u DiskUsage) CacheBytes() int64 {
	var total int64
	for _, record := range u.BuildCache {
		if !record.Shared {
			total += record.Size
		}
	}
	return total
}

// DiskUsage answers the room taken by the kinds asked for, of everything on the
// machine. It can take minutes on a full one.
func (c *Client) DiskUsage(ctx context.Context, kinds ...DiskKind) (DiskUsage, error) {
	query := url.Values{}
	for _, kind := range kinds {
		query.Add("type", string(kind))
	}
	ctx, cancel := c.longContext(ctx)
	defer cancel()

	var usage DiskUsage
	ask := request{op: "measure disk usage", method: http.MethodGet, path: "/system/df", query: query, maxBytes: maxDiskUsageBytes}
	if err := c.exchange(ctx, ask, &usage); err != nil {
		return DiskUsage{}, err
	}
	return usage, nil
}
