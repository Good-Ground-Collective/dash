package docker

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"sync/atomic"
)

// BuildOptions is one image build.
type BuildOptions struct {
	// Context is a tar of the build context. It is never closed. A Read of it
	// that is blocked when the build ends cannot be interrupted, so that one
	// Read may return after BuildImage has; nothing more is read after it.
	Context io.Reader
	// Dockerfile is the Dockerfile's path inside Context. Empty means
	// Dockerfile.
	Dockerfile string
	Tags       []string
	BuildArgs  map[string]string
	Labels     map[string]string
	// PullBase looks for a newer base image even when one is here.
	PullBase bool
	// NoNetwork gives the build's RUN steps no network. It does not stop what
	// the engine fetches itself, such as an ADD of a URL.
	NoNetwork bool
	// Progress, when not nil, is told of each step.
	Progress func(Progress)
}

// BuildImage builds an image with BuildKit and answers its ID. When ctx or the
// long call limit ends it, the engine is made to stop the build before
// BuildImage returns, for at most BuildCancelLimit.
func (c *Client) BuildImage(ctx context.Context, options BuildOptions) (string, error) {
	const op = "build image"
	for _, tag := range options.Tags {
		if err := checkImage(op, tag); err != nil {
			return "", err
		}
	}
	buildID := rand.Text()
	query := url.Values{"version": {"2"}, "t": options.Tags, "buildid": {buildID}}
	if options.Dockerfile != "" {
		query.Set("dockerfile", options.Dockerfile)
	}
	if options.PullBase {
		query.Set("pull", "1")
	}
	if options.NoNetwork {
		query.Set("networkmode", "none")
	}
	for name, values := range map[string]map[string]string{"buildargs": options.BuildArgs, "labels": options.Labels} {
		if len(values) == 0 {
			continue
		}
		encoded, err := json.Marshal(values)
		if err != nil {
			return "", &Error{Op: op, Message: "the request could not be written"}
		}
		query.Set(name, string(encoded))
	}
	if options.Context == nil {
		return "", &Error{Op: op, Message: "there is no build context"}
	}

	ctx, cancel := c.longContext(ctx)
	defer cancel()
	tarball := &contextReader{reader: options.Context}
	body := interruptible(ctx, tarball)
	defer func() { _ = body.Close() }()
	build := request{
		op: op, method: http.MethodPost, path: "/build", query: query,
		contentType: "application/x-tar", body: body,
		secrets: append(buildArgValues(options.BuildArgs), buildID),
	}
	var id string
	err := c.followBuild(ctx, buildID, build, options.Progress, func(line progressLine) {
		if line.ID != "moby.image.id" {
			return
		}
		var built struct{ ID string }
		if json.Unmarshal(line.Aux, &built) == nil {
			id = built.ID
		}
	}, func() bool { return id != "" })

	if failed := tarball.failed.Load(); err != nil && failed != nil && ctx.Err() == nil {
		return "", build.failure("the build context could not be read", *failed)
	}
	if err != nil {
		return "", err
	}
	return id, nil
}

// interruptible answers a reader of source whose Read returns once ctx ends or
// it is closed, even while source's own Read is blocked. The goroutine copying
// from source ends with that Read.
func interruptible(ctx context.Context, source io.Reader) io.ReadCloser {
	reader, writer := io.Pipe()
	stop := context.AfterFunc(ctx, func() { _ = reader.CloseWithError(ctx.Err()) })
	go func() {
		_, err := io.Copy(writer, source)
		stop()
		_ = writer.CloseWithError(err)
	}()
	return reader
}

// contextReader remembers why reading the build context failed, so the failure
// is not taken for the engine's.
type contextReader struct {
	reader io.Reader
	failed atomic.Pointer[error]
}

func (r *contextReader) Read(p []byte) (int, error) {
	n, err := r.reader.Read(p)
	if err != nil && err != io.EOF {
		r.failed.Store(&err)
	}
	return n, err
}
