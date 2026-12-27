package sandbox

import (
	"archive/tar"
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"slices"
	"strings"

	"github.com/moby/patternmatcher"
	"github.com/moby/patternmatcher/ignorefile"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
)

const (
	ignoreFile = ".dockerignore"

	maxContextBytes   = 512 << 20
	maxContextEntries = 200_000
)

var errFileChanged = errors.New("a file changed size while it was read")

// sendBuild builds with the clone as the context, streamed as it is read, and
// content as the Dockerfile at dockerfile.
func (b *Builder) sendBuild(ctx context.Context, folder *clone, dockerfile string, content []byte, options docker.BuildOptions) error {
	dockerfile = path.Clean(dockerfile)
	ignored, err := folder.ignored(dockerfile)
	if err != nil {
		return err
	}

	reader, writer := io.Pipe()
	packed := make(chan error, 1)
	go func() {
		err := folder.pack(ctx, writer, ignored, dockerfile, content)
		_ = writer.CloseWithError(err)
		packed <- err
	}()
	options.Context, options.Dockerfile = reader, dockerfile
	_, err = b.Engine.BuildImage(ctx, options)
	_ = reader.Close()

	if packErr := <-packed; packErr != nil && !errors.Is(packErr, io.ErrClosedPipe) {
		return fmt.Errorf("the build context could not be read: %w", packErr)
	}
	return err
}

// ignored answers what the context leaves out by the ignore file of the
// Dockerfile, or else the clone's, or nil when it has neither. The engine does
// not apply one to a context it is sent.
func (c *clone) ignored(dockerfile string) (*patternmatcher.PatternMatcher, error) {
	for _, name := range []string{dockerfile + ignoreFile, ignoreFile} {
		content, err := c.read(name, dockerfileMaxBytes)
		if errors.Is(err, fs.ErrNotExist) {
			continue
		}
		if err != nil {
			return nil, fmt.Errorf("read %s: %w", name, err)
		}
		patterns, err := ignorefile.ReadAll(bytes.NewReader(content))
		if err != nil {
			return nil, fmt.Errorf("read %s: %w", name, err)
		}
		matcher, err := patternmatcher.New(patterns)
		if err != nil {
			return nil, fmt.Errorf("read %s: %w", name, err)
		}
		return matcher, nil
	}
	return nil, nil
}

// packer writes a clone as the tar of a build context.
type packer struct {
	clone      *clone
	tar        *tar.Writer
	ignored    *patternmatcher.PatternMatcher
	dockerfile string

	bytes   int64
	entries int
}

// pack writes the Dockerfile and then the clone: regular files, folders and
// links, owned by root, without .git, without what is ignored and without links
// that point out of the clone.
func (c *clone) pack(ctx context.Context, out io.Writer, ignored *patternmatcher.PatternMatcher, dockerfile string, content []byte) error {
	p := &packer{clone: c, tar: tar.NewWriter(out), ignored: ignored, dockerfile: dockerfile}
	header := &tar.Header{Typeflag: tar.TypeReg, Name: dockerfile, Mode: 0o644, Size: int64(len(content))}
	if err := p.tar.WriteHeader(header); err != nil {
		return err
	}
	if _, err := p.tar.Write(content); err != nil {
		return err
	}
	if err := p.folder(ctx, ".", patternmatcher.MatchInfo{}); err != nil {
		return err
	}
	return p.tar.Close()
}

func (p *packer) folder(ctx context.Context, name string, parent patternmatcher.MatchInfo) error {
	folder, err := p.clone.root.Open(name)
	if err != nil {
		return err
	}
	entries, err := folder.ReadDir(-1)
	if err := errors.Join(err, folder.Close()); err != nil {
		return err
	}
	slices.SortFunc(entries, func(a, b fs.DirEntry) int { return strings.Compare(a.Name(), b.Name()) })

	for _, entry := range entries {
		if err := ctx.Err(); err != nil {
			return err
		}
		if err := p.entry(ctx, path.Join(name, entry.Name()), parent); err != nil {
			return err
		}
	}
	return nil
}

func (p *packer) entry(ctx context.Context, name string, parent patternmatcher.MatchInfo) error {
	info, err := p.clone.root.Lstat(name)
	if err != nil {
		return err
	}
	if strings.EqualFold(path.Base(name), gitFolder) || (p.clone.git != nil && os.SameFile(info, p.clone.git)) {
		return nil
	}
	p.entries++
	if p.entries > maxContextEntries {
		return fmt.Errorf("it holds more than %d files and folders", maxContextEntries)
	}
	skipped, matched, err := p.matches(name, parent)
	if err != nil {
		return err
	}

	switch mode := info.Mode(); {
	case mode.IsDir():
		if skipped && !p.ignored.Exclusions() {
			return nil
		}
		if !skipped {
			if err := p.header(tar.TypeDir, name+"/", "", info, 0); err != nil {
				return err
			}
		}
		return p.folder(ctx, name, matched)
	case skipped || name == p.dockerfile:
		return nil
	case mode&fs.ModeSymlink != 0:
		return p.link(name, info)
	case mode.IsRegular():
		return p.file(name, info)
	}
	return nil
}

func (p *packer) matches(name string, parent patternmatcher.MatchInfo) (bool, patternmatcher.MatchInfo, error) {
	if p.ignored == nil {
		return false, patternmatcher.MatchInfo{}, nil
	}
	return p.ignored.MatchesUsingParentResults(filepath.FromSlash(name), parent)
}

func (p *packer) header(kind byte, name, target string, info fs.FileInfo, size int64) error {
	return p.tar.WriteHeader(&tar.Header{
		Typeflag: kind, Name: name, Linkname: target, Size: size,
		Mode: int64(info.Mode().Perm()), ModTime: info.ModTime(), Format: tar.FormatPAX,
	})
}

func (p *packer) link(name string, info fs.FileInfo) error {
	target, err := p.clone.root.Readlink(name)
	if err != nil {
		return err
	}
	if !filepath.IsLocal(path.Join(path.Dir(name), target)) || path.IsAbs(target) {
		return nil
	}
	return p.header(tar.TypeSymlink, name, target, info, 0)
}

func (p *packer) file(name string, found fs.FileInfo) error {
	file, info, err := p.clone.openRegular(name, found)
	if err != nil {
		return fmt.Errorf("open %s: %w", name, err)
	}
	defer func() { _ = file.Close() }()

	p.bytes += info.Size()
	if p.bytes > maxContextBytes {
		return fmt.Errorf("it is larger than %d bytes", maxContextBytes)
	}
	if err := p.header(tar.TypeReg, name, "", info, info.Size()); err != nil {
		return err
	}
	if err := copyExactly(p.tar, file, info.Size()); err != nil {
		return fmt.Errorf("read %s: %w", name, err)
	}
	return nil
}

// copyExactly copies the size bytes a file was said to hold, and fails when it
// holds fewer or more.
func copyExactly(out io.Writer, file io.Reader, size int64) error {
	_, err := io.CopyN(out, file, size)
	if errors.Is(err, io.EOF) {
		return errFileChanged
	}
	if err != nil {
		return err
	}
	if n, _ := file.Read(make([]byte, 1)); n > 0 {
		return errFileChanged
	}
	return nil
}
