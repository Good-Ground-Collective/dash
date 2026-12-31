package sandbox

import (
	"context"
	"errors"
	"fmt"
	"os"
	"strings"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/atomicfile"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/toolchain"
)

const (
	seenVerdict     = "seen"
	unseenVerdict   = "unseen"
	untestedVerdict = "untested"
	slowVerdict     = "slow"
	goneVerdict     = "gone"
	noFolderVerdict = "no-folder"
	failedVerdict   = "failed"

	imageNotBuiltVerdict    = "image-not-built"
	imageDownloadingVerdict = "image-downloading"
	imageFailedVerdict      = "image-failed"
)

// errTestFailed is the recorded form of an engine's failure of a test.
var errTestFailed = errors.New("the container engine failed the daemon's test of the bench's folders")

// verdicts pairs each word of the record with the error it stands for.
func verdicts() []struct {
	word string
	err  error
} {
	return []struct {
		word string
		err  error
	}{
		{unseenVerdict, docker.ErrMount},
		{untestedVerdict, toolchain.ErrFoldersUntested},
		{slowVerdict, context.DeadlineExceeded},
		{goneVerdict, docker.ErrUnavailable},
		{noFolderVerdict, toolchain.ErrNoTestFolder},
		{failedVerdict, errTestFailed},
		{imageNotBuiltVerdict, errBaseNotBuilt},
		{imageDownloadingVerdict, errBaseDownloading},
		{imageFailedVerdict, errBaseFailed},
	}
}

// record keeps at VerdictPath what a test of subject found, for a process that
// does not test. A failure to write it costs only that process its answer.
func (b *Builder) record(subject testSubject, result error) {
	if b.VerdictPath == "" {
		return
	}
	_ = atomicfile.Write(b.VerdictPath, []byte(verdictOf(result)+"\n"+subject.recorded()), 0o600)
}

// verdictOf is the word for the kind of result a test had.
func verdictOf(result error) string {
	if result == nil {
		return seenVerdict
	}
	for _, known := range verdicts() {
		if errors.Is(result, known.err) {
			return known.word
		}
	}
	return failedVerdict
}

// recorded is what of the subject another process can compare with its own.
func (s testSubject) recorded() string {
	return strings.Join([]string{s.engine, s.apiVersion, s.kernel, s.platform, s.image}, "\n")
}

// RecordedFolders answers what the running daemon last found of the bench's
// folders, for a process that must not test them: one that can be stopped at any
// moment, or runs as another user than the bench's, would leave containers and
// files behind.
type RecordedFolders struct {
	// Builder has the VerdictPath of the daemon's, and the same engine and base
	// image.
	Builder *Builder
}

// CheckFolders answers as the daemon's CheckFolders last did, or
// toolchain.ErrFoldersUntested when the daemon has recorded nothing of this
// engine and base image. Without the base image and a record of that it answers
// nil, as no daemon is known to be fetching it.
func (r RecordedFolders) CheckFolders(ctx context.Context) error {
	subject, err := r.Builder.subjectOnEngine(ctx)
	unrecorded := toolchain.ErrFoldersUntested
	if isMissingImage(err) {
		unrecorded = nil
	} else if err != nil {
		return err
	}

	content, err := os.ReadFile(r.Builder.VerdictPath)
	if err != nil {
		return unrecorded
	}
	verdict, recorded, _ := strings.Cut(string(content), "\n")
	if recorded != subject.recorded() {
		return unrecorded
	}
	if verdict == seenVerdict {
		return nil
	}
	for _, known := range verdicts() {
		if verdict == known.word {
			return fmt.Errorf("the daemon's last test of the bench's folders: %w", known.err)
		}
	}
	return toolchain.ErrFoldersUntested
}

// ForgetFolders does nothing, as the record is the daemon's.
func (RecordedFolders) ForgetFolders() {}
