package sandbox

import (
	"context"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"fmt"
	"regexp"
	"strings"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const (
	cacheRepository    = "dash-sandbox/"
	cacheMountArgument = "BUILDKIT_CACHE_MOUNT_NS"

	maxSlugText  = 40
	slugHashText = 16
	taskHashText = 8
)

var outsideSlug = regexp.MustCompile(`[^a-z0-9]+`)

// stackImage answers the image the task runs in, and whether it is the one of
// an earlier run, taken in place of building the Dockerfile.
func (b *Builder) stackImage(ctx context.Context, request Request, file standards.StackFile, hold *holdSet) (docker.Image, bool, error) {
	if file.Dockerfile != "" {
		return b.builtImage(ctx, request, file.Dockerfile, hold)
	}
	image, err := b.unbuiltImage(ctx, file)
	return image, false, err
}

func (b *Builder) unbuiltImage(ctx context.Context, file standards.StackFile) (docker.Image, error) {
	switch {
	case file.Image != "":
		image, err := b.namedImage(ctx, file.Image)
		if err != nil {
			return docker.Image{}, quietImageFailure("the image of the stack file could not be pulled", err)
		}
		return image, nil
	default:
		image, err := b.base(ctx)
		if err != nil {
			return docker.Image{}, imageFailure("the sandbox image could not be had", err)
		}
		return image, nil
	}
}

// namedImage answers an image the stack file names. It is pulled even when it
// is here, so that an image which only this machine holds is not reached by
// naming it.
func (b *Builder) namedImage(ctx context.Context, ref string) (docker.Image, error) {
	if namesCache(ref) {
		return docker.Image{}, errReservedName
	}
	if namesBase(ref) {
		return b.base(ctx)
	}
	ref = withTag(ref)
	if err := b.Engine.PullImage(ctx, ref, nil); err != nil {
		return docker.Image{}, err
	}
	return b.Engine.InspectImage(ctx, ref)
}

// cacheKey is where the image of a repository's Dockerfile is kept.
type cacheKey struct {
	repository string
	slug       string
	hash       string
}

// newCacheKey hashes the Dockerfile with the base reference, which holds the
// daemon's version, so that a new daemon builds again, and with the bench's
// value, so that two daemons on one machine share no tag.
func newCacheKey(repository string, dockerfile []byte, base, bench string) cacheKey {
	repository = strings.ToLower(repository)

	hash := sha256.New()
	_, _ = hash.Write(binary.BigEndian.AppendUint64(nil, uint64(len(dockerfile))))
	_, _ = hash.Write(dockerfile)
	_, _ = hash.Write([]byte(base))
	_, _ = hash.Write([]byte(bench))

	return cacheKey{repository: repository, slug: repositorySlug(repository), hash: hex.EncodeToString(hash.Sum(nil))}
}

// repositorySlug names the repository in the name of something the engine
// holds, readably and with no two repositories the same. repository is in lower
// case, as GitHub matches names whatever their case.
func repositorySlug(repository string) string {
	readable := strings.Trim(outsideSlug.ReplaceAllString(repository, "-"), "-")
	readable = strings.Trim(readable[:min(len(readable), maxSlugText)], "-")
	if readable == "" {
		readable = "repository"
	}
	return readable + "-" + shortHash(repository, slugHashText)
}

func shortHash(text string, length int) string {
	sum := sha256.Sum256([]byte(text))
	return hex.EncodeToString(sum[:])[:length]
}

func (k cacheKey) sharedTag() string { return cacheRepository + k.slug + ":" + k.hash }

// taskTag is the tag of a build no other task may use.
func (k cacheKey) taskTag(taskID string) string {
	return k.sharedTag() + "-" + shortHash(taskID, taskHashText)
}

// cacheMounts is the name space of the build's cache mounts, which no other
// repository shares, and no other task when an agent has worked in the folder.
func (k cacheKey) cacheMounts(request Request) string {
	if request.ReusedFolder {
		return k.slug + "-" + shortHash(request.TaskID, taskHashText)
	}
	return k.slug
}

func (k cacheKey) matches(image docker.Image) bool {
	return image.Labels[LabelRepository] == k.repository && image.Labels[LabelDockerfile] == k.hash
}

// cached answers the image under tag when it was built from this key.
func (b *Builder) cached(ctx context.Context, key cacheKey, tag string) (docker.Image, bool, error) {
	image, err := b.Engine.InspectImage(ctx, tag)
	if errors.Is(err, docker.ErrNotFound) {
		return docker.Image{}, false, nil
	}
	if err != nil {
		return docker.Image{}, false, fmt.Errorf("look for the built image: %w", err)
	}
	return image, key.matches(image), nil
}

// builtImage answers the image of the repository's Dockerfile, built unless an
// earlier task built it. A folder an agent has worked in may use the shared
// image, and what it builds is kept under a tag of its own. When the folder's
// steps may not have the network, the image of the task's earlier run is taken
// in place of a build, and without one the build has no network.
func (b *Builder) builtImage(ctx context.Context, request Request, dockerfile string, hold *holdSet) (docker.Image, bool, error) {
	folder, err := openClone(request.Dir)
	if err != nil {
		return docker.Image{}, false, err
	}
	defer folder.close()
	source, err := folder.read(dockerfile, dockerfileMaxBytes)
	if err != nil {
		return docker.Image{}, false, quietImageFailure("the Dockerfile of the stack file is missing, too large or not a plain file of the repository", err)
	}
	base, err := b.baseReference()
	if err != nil {
		return docker.Image{}, false, imageFailure("the image cannot be built", err)
	}

	key := newCacheKey(request.Repository, source, base, b.bench())
	tag := key.sharedTag()
	if err := hold.take(ctx, tag, key.taskTag(request.TaskID)); err != nil {
		return docker.Image{}, false, err
	}
	image, found, err := b.cached(ctx, key, tag)
	if err != nil || found {
		return image, false, err
	}
	if request.ReusedFolder {
		tag = key.taskTag(request.TaskID)
	}

	unlock, err := b.builds.lock(ctx, tag)
	if err != nil {
		return docker.Image{}, false, err
	}
	defer unlock()
	if image, found, err := b.cached(ctx, key, tag); err != nil || found {
		return image, false, err
	}
	if request.offline() {
		if image, found, err := b.earlierImage(ctx, request.EarlierImage); err != nil || found {
			return image, found, err
		}
	}
	image, err = b.buildImage(ctx, request, key, tag, folder, dockerfile, source)
	var failure *Error
	if request.offline() && errors.As(err, &failure) {
		failure.Message += offlineNote
	}
	return image, false, err
}

// earlierImage answers the image of an earlier run of the task, if the engine
// still holds it.
func (b *Builder) earlierImage(ctx context.Context, id string) (docker.Image, bool, error) {
	if id == "" {
		return docker.Image{}, false, nil
	}
	image, err := b.Engine.InspectImage(ctx, id)
	if errors.Is(err, docker.ErrNotFound) {
		return docker.Image{}, false, nil
	}
	if err != nil {
		return docker.Image{}, false, fmt.Errorf("look for the image of the earlier run: %w", err)
	}
	return image, true, nil
}

func (b *Builder) buildImage(ctx context.Context, request Request, key cacheKey, tag string, folder *clone, dockerfile string, source []byte) (docker.Image, error) {
	rewritten, err := b.prepareDockerfile(ctx, source, request.offline())
	if err != nil {
		return docker.Image{}, err
	}
	labels := createdLabels(request.TaskID, request.ClaimID)
	labels[LabelRepository], labels[LabelDockerfile] = key.repository, key.hash
	if bench := b.bench(); bench != "" {
		labels[LabelBenchImage] = bench
	}
	if err := b.Records.RecordImage(request.TaskID, tag); err != nil {
		return docker.Image{}, fmt.Errorf("record the image to build: %w", err)
	}

	options := docker.BuildOptions{
		Dockerfile: dockerfile,
		Tags:       []string{tag},
		Labels:     labels,
		BuildArgs:  map[string]string{cacheMountArgument: key.cacheMounts(request)},
		NoNetwork:  request.offline(),
	}
	if err := b.buildWithinLimit(ctx, folder, dockerfile, rewritten, options); err != nil {
		return docker.Image{}, err
	}

	built, err := b.Engine.InspectImage(ctx, tag)
	if err != nil {
		return docker.Image{}, imageFailure("the built image cannot be found", err)
	}
	if !key.matches(built) || built.Labels[LabelTaskID] != request.TaskID || built.Labels[LabelBenchDaemon] != benchDaemonValue {
		unlabelled := errors.New("the engine did not label the image")
		return docker.Image{}, imageFailure("the built image was removed", errors.Join(unlabelled, b.Engine.RemoveImage(context.WithoutCancel(ctx), tag)))
	}
	return built, nil
}

// buildWithinLimit sends the build and ends it once it has run for the build
// limit, which is the repository's doing. An end of ctx is not.
func (b *Builder) buildWithinLimit(ctx context.Context, folder *clone, dockerfile string, content []byte, options docker.BuildOptions) error {
	building, cancel := context.WithTimeout(ctx, b.buildLimit())
	defer cancel()

	err := b.sendBuild(building, folder, dockerfile, content, options)
	switch {
	case err == nil:
		return nil
	case ctx.Err() == nil && errors.Is(building.Err(), context.DeadlineExceeded):
		message := fmt.Sprintf("the image could not be built: the build ran past its limit of %s", b.buildLimit())
		return &Error{Code: CodeImageFailed, Message: message, cause: err}
	default:
		return imageFailure("the image could not be built", err)
	}
}
