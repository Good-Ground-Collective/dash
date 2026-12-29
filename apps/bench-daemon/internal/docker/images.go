package docker

import (
	"context"
	"net/http"
	"net/url"
	"strings"
)

// Image is an image the engine holds.
type Image struct {
	ID     string
	Tags   []string
	Labels map[string]string
	Size   int64
	// OnBuild holds the instructions a build that starts FROM the image runs.
	OnBuild []string
	// Layers are the digests of the image's layers, the lowest first.
	Layers []string
}

// InspectImage answers the image ref names, by reference or ID, or ErrNotFound.
func (c *Client) InspectImage(ctx context.Context, ref string) (Image, error) {
	const op = "inspect image"
	path, err := imagePath(op, ref)
	if err != nil {
		return Image{}, err
	}
	var said struct {
		ID       string `json:"Id"`
		RepoTags []string
		Size     int64
		Config   struct {
			Labels  map[string]string
			OnBuild []string
		}
		RootFS struct{ Layers []string }
	}
	if err := c.call(ctx, request{op: op, method: http.MethodGet, path: path + "/json"}, &said); err != nil {
		return Image{}, err
	}
	return Image{ID: said.ID, Tags: said.RepoTags, Labels: said.Config.Labels, Size: said.Size, OnBuild: said.Config.OnBuild, Layers: said.RootFS.Layers}, nil
}

// ImageHistory answers the bytes each step of the image's build added, the last
// step first, or ErrNotFound. A step that made no layer has size 0, as a layer
// may too. A negative number is one the engine left out.
func (c *Client) ImageHistory(ctx context.Context, ref string) ([]int64, error) {
	const op = "read image history"
	path, err := imagePath(op, ref)
	if err != nil {
		return nil, err
	}
	var said []struct{ Size *int64 }
	if err := c.call(ctx, request{op: op, method: http.MethodGet, path: path + "/history"}, &said); err != nil {
		return nil, err
	}
	sizes := make([]int64, len(said))
	for i, step := range said {
		sizes[i] = -1
		if step.Size != nil {
			sizes[i] = *step.Size
		}
	}
	return sizes, nil
}

// imagePath is the path of the image ref names, refusing a reference that would
// address something else.
func imagePath(op, ref string) (string, error) {
	if err := checkImage(op, ref); err != nil {
		return "", err
	}
	segments := strings.Split(ref, "/")
	for i, segment := range segments {
		segments[i] = url.PathEscape(segment)
	}
	return "/images/" + strings.Join(segments, "/"), nil
}

// RemoveImage removes the tag ref names, and the image once nothing else names
// it.
func (c *Client) RemoveImage(ctx context.Context, ref string) error {
	const op = "remove image"
	path, err := imagePath(op, ref)
	if err != nil {
		return err
	}
	return c.call(ctx, request{op: op, method: http.MethodDelete, path: path}, nil)
}

// PullImage pulls ref, which names a tag or a digest, and returns once the
// image is here. A progress that is not nil is told of each step.
func (c *Client) PullImage(ctx context.Context, ref string, progress func(Progress)) error {
	const op = "pull image"
	repository, tag, err := repositoryAndTag(op, ref)
	if err != nil {
		return err
	}

	ctx, cancel := c.longContext(ctx)
	defer cancel()
	pull := request{op: op, method: http.MethodPost, path: "/images/create", query: url.Values{"fromImage": {repository}, "tag": {tag}}}
	finished := false
	return c.follow(ctx, pull, progress, func(line progressLine) {
		finished = finished || strings.HasPrefix(line.Status, "Status: ")
	}, func() bool { return finished })
}

// PruneImages removes every unused image carrying all of labels, tagged or not,
// and answers the bytes freed.
func (c *Client) PruneImages(ctx context.Context, labels map[string]string) (int64, error) {
	const op = "prune images"
	query, err := labelQuery(op, labels, map[string]string{"dangling": "false"})
	if err != nil {
		return 0, err
	}
	return c.prune(ctx, request{op: op, method: http.MethodPost, path: "/images/prune", query: query})
}

func (c *Client) prune(ctx context.Context, r request) (int64, error) {
	ctx, cancel := c.longContext(ctx)
	defer cancel()
	var said struct{ SpaceReclaimed int64 }
	if err := c.exchange(ctx, r, &said); err != nil {
		return 0, err
	}
	return said.SpaceReclaimed, nil
}
