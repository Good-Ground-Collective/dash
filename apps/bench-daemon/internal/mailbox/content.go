package mailbox

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/files"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/messageid"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const (
	maxContentBytes     = 2 * 1024 * 1024
	maxConfirmedHashes  = 10000
	artifactKind        = "agent.artifact"
	maxArtifactVersion  = 999
	statusMessageLength = 500
)

var contentHashPattern = regexp.MustCompile(`^[0-9a-f]{64}$`)

// HasContentFunc asks Dash whether it already holds the content with this
// sha256. dash.ErrKeyRejected means Dash refuses the key.
type HasContentFunc func(ctx context.Context, sha256 string) (bool, error)

// UploadContentFunc puts content, with its media type, where Dash keeps the
// content with this sha256. An error that is a *dash.ArtifactRefusedError means
// Dash will never take the content; any other error means it was not taken and
// will be sent again, and dash.ErrKeyRejected means Dash refuses the key.
type UploadContentFunc func(ctx context.Context, sha256, mediaType string, content []byte) error

// contentRef is one variant's content as an agent.artifact names it.
type contentRef struct {
	sha256    string
	mediaType string
}

// artifactEnvelope is the part of an agent.artifact the Forwarder reads: the
// identity its rejection is addressed to and the content it names.
type artifactEnvelope struct {
	artifactID string
	version    int
	sessionID  string
	contents   []contentRef
}

// addressable is true when the artifact's identity can be written into a
// rejection. Dash judges an artifact that lacks one itself.
func (a artifactEnvelope) addressable() bool {
	return dash.IsUUID(a.artifactID) && a.version >= 1 && a.version <= maxArtifactVersion && a.sessionID != ""
}

// readArtifact reads an agent.artifact and the content it names, and is false
// for any other envelope.
func readArtifact(raw json.RawMessage) (artifactEnvelope, bool) {
	var envelope struct {
		Kind    string `json:"kind"`
		Payload struct {
			ArtifactID string `json:"artifactId"`
			Version    int    `json:"version"`
			SessionID  string `json:"sessionId"`
			Variants   []struct {
				Content struct {
					Sha256    string `json:"sha256"`
					MediaType string `json:"mediaType"`
				} `json:"content"`
			} `json:"variants"`
		} `json:"payload"`
	}
	if err := json.Unmarshal(raw, &envelope); err != nil || envelope.Kind != artifactKind {
		return artifactEnvelope{}, false
	}
	payload := envelope.Payload
	artifact := artifactEnvelope{artifactID: payload.ArtifactID, version: payload.Version, sessionID: payload.SessionID}
	seen := map[string]struct{}{}
	for _, variant := range payload.Variants {
		sha := variant.Content.Sha256
		if _, again := seen[sha]; again {
			continue
		}
		seen[sha] = struct{}{}
		artifact.contents = append(artifact.contents, contentRef{sha256: sha, mediaType: variant.Content.MediaType})
	}
	return artifact, true
}

// contentRefusal is a reason content can never be sent, in the terms an
// artifact.status problem gives it.
type contentRefusal struct {
	code    standards.ArtifactStatusV1PayloadProblemsElemCode
	message string
}

// confirmedContent remembers the hashes Dash is known to hold, so a pass does
// not ask again for content it has already seen taken. Its zero value is empty.
type confirmedContent struct {
	hashes map[string]struct{}
}

func (c *confirmedContent) holds(sha256 string) bool {
	_, held := c.hashes[sha256]
	return held
}

func (c *confirmedContent) confirm(sha256 string) {
	if c.hashes == nil || len(c.hashes) >= maxConfirmedHashes {
		c.hashes = map[string]struct{}{}
	}
	c.hashes[sha256] = struct{}{}
}

func (c *confirmedContent) forget() { c.hashes = nil }

func sessionOf(outboxFile string) string { return filepath.Dir(filepath.Dir(outboxFile)) }

// prepareContent makes sure Dash holds the content each agent.artifact in the
// batch names, uploading what it lacks, and answers the files still to send.
// An artifact whose content can never be sent is answered in its session's
// inbox with a rejected artifact.status, and its file is deleted. Any other
// failure leaves every file in place and is returned, so the batch is sent
// again; dash.ErrKeyRejected is returned as it is.
func (f *Forwarder) prepareContent(ctx context.Context, batch []envelopeFile) ([]envelopeFile, error) {
	if f.HasContent == nil || f.UploadContent == nil {
		return batch, nil
	}

	var kept []envelopeFile
	for _, file := range batch {
		artifact, isArtifact := readArtifact(file.raw)
		if !isArtifact || !artifact.addressable() {
			kept = append(kept, file)
			continue
		}

		refusal, err := f.ensureContent(ctx, sessionOf(file.path), artifact)
		if err != nil {
			return nil, err
		}
		if refusal == nil {
			kept = append(kept, file)
			continue
		}
		if err := f.rejectArtifact(file, artifact, *refusal); err != nil {
			return nil, err
		}
	}
	return kept, nil
}

// ensureContent uploads the artifact's content Dash does not hold, and
// answers the first reason any of it can never be sent.
func (f *Forwarder) ensureContent(ctx context.Context, session string, artifact artifactEnvelope) (*contentRefusal, error) {
	for _, ref := range artifact.contents {
		// An invalid hash is never sent to Dash's content routes or confirmed.
		// The envelope stays in the batch, and Dash judges it and answers it invalid.
		if !contentHashPattern.MatchString(ref.sha256) {
			continue
		}
		if f.confirmed.holds(ref.sha256) {
			continue
		}
		refusal, err := f.ensureOne(ctx, session, ref)
		if refusal != nil || err != nil {
			return refusal, err
		}
		f.confirmed.confirm(ref.sha256)
	}
	return nil, nil
}

func (f *Forwarder) ensureOne(ctx context.Context, session string, ref contentRef) (*contentRefusal, error) {
	held, err := f.HasContent(ctx, ref.sha256)
	if err != nil {
		return nil, err
	}
	if held {
		return nil, nil
	}

	file, err := standards.ArtifactContentFile(session, ref.sha256)
	if err != nil {
		return nil, nil
	}
	info, err := f.files().Stat(file)
	if f.Files != nil && ((err != nil && !errors.Is(err, fs.ErrNotExist)) || (err == nil && !info.Mode().IsRegular())) {
		return &contentRefusal{
			code:    standards.ArtifactStatusV1PayloadProblemsElemCodeHashMismatch,
			message: fmt.Sprintf("The content file artifacts/%s is not a readable file, so no content could be uploaded for it.", ref.sha256),
		}, nil
	}
	if errors.Is(err, fs.ErrNotExist) {
		return &contentRefusal{
			code:    standards.ArtifactStatusV1PayloadProblemsElemCodeHashMismatch,
			message: fmt.Sprintf("The content file artifacts/%s is missing, so no content could be uploaded for it.", ref.sha256),
		}, nil
	}
	if err != nil {
		return nil, fmt.Errorf("check the content file %s: %w", file, err)
	}
	if info.Size() > maxContentBytes {
		return &contentRefusal{
			code:    standards.ArtifactStatusV1PayloadProblemsElemCodeTooLarge,
			message: fmt.Sprintf("The content file artifacts/%s is over 2 MiB.", ref.sha256),
		}, nil
	}

	content, err := f.files().ReadFile(file)
	if err != nil {
		return nil, fmt.Errorf("read the content file %s: %w", file, err)
	}

	err = f.UploadContent(ctx, ref.sha256, ref.mediaType, content)
	var refused *dash.ArtifactRefusedError
	if errors.As(err, &refused) {
		return &contentRefusal{code: problemCode(refused.Issue), message: truncate(refused.Message)}, nil
	}
	return nil, err
}

// problemCode is the artifact.status problem code for an upload issue Dash named.
func problemCode(issue string) standards.ArtifactStatusV1PayloadProblemsElemCode {
	switch issue {
	case "too-large":
		return standards.ArtifactStatusV1PayloadProblemsElemCodeTooLarge
	case "unsupported-media-type":
		return standards.ArtifactStatusV1PayloadProblemsElemCodeUnsupportedKind
	default:
		return standards.ArtifactStatusV1PayloadProblemsElemCodeHashMismatch
	}
}

func truncate(message string) string {
	if message == "" {
		return "Dash refused the content."
	}
	return clip(message, statusMessageLength)
}

// rejectArtifact tells the agent its artifact was rejected, by writing an
// artifact.status into its session's inbox, and then deletes the envelope's
// file and the content it alone named. The file stays when the status cannot
// be written.
func (f *Forwarder) rejectArtifact(file envelopeFile, artifact artifactEnvelope, refusal contentRefusal) error {
	session := sessionOf(file.path)
	status := standards.ArtifactStatusV1{
		EmittedAt:     time.Now().UTC(),
		ID:            messageid.New(),
		Kind:          "artifact.status",
		SchemaVersion: "1.0",
		Payload: standards.ArtifactStatusV1Payload{
			ArtifactID:      artifact.artifactID,
			ArtifactVersion: artifact.version,
			SessionID:       artifact.sessionID,
			State:           standards.ArtifactStatusV1PayloadStateRejected,
			Problems: []standards.ArtifactStatusV1PayloadProblemsElem{
				{Code: refusal.code, Message: refusal.message},
			},
		},
	}
	content, err := json.Marshal(status)
	if err != nil {
		return fmt.Errorf("encode the rejection: %w", err)
	}
	target, err := standards.InboxFile(session, fmt.Sprintf("%s.v%d.status.json", artifact.artifactID, artifact.version))
	if err != nil {
		return fmt.Errorf("name the rejection file: %w", err)
	}
	if err := f.files().Write(target, content, answerMode); err != nil {
		return fmt.Errorf("write the rejection: %w", err)
	}

	f.noteRejected(session, artifact.artifactID)
	f.logRelay("rejected the artifact in %s (%s): %s", file.path, refusal.code, refusal.message)
	if err := f.files().Remove(file.path); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return fmt.Errorf("delete the rejected %s: %w", file.path, err)
	}
	f.releaseContent([]envelopeFile{file})
	return nil
}

// releaseContent deletes the content files the deleted envelopes named once no
// envelope still in their session's outbox names them. A failure is logged
// and keeps the content, which the session folder's own retention removes.
func (f *Forwarder) releaseContent(deleted []envelopeFile) {
	sessions := map[string]map[string]struct{}{}
	for _, file := range deleted {
		artifact, isArtifact := readArtifact(file.raw)
		if !isArtifact {
			continue
		}
		session := sessionOf(file.path)
		if sessions[session] == nil {
			sessions[session] = map[string]struct{}{}
		}
		for _, ref := range artifact.contents {
			sessions[session][ref.sha256] = struct{}{}
		}
	}

	for session, hashes := range sessions {
		remaining, err := namedContent(f.files(), session)
		if err != nil {
			f.logRelay("kept the artifact content of %s: %v", session, err)
			continue
		}
		for sha256 := range hashes {
			if _, needed := remaining[sha256]; needed {
				continue
			}
			f.removeContent(session, sha256)
		}
	}
}

func (f *Forwarder) removeContent(session, sha256 string) {
	file, err := standards.ArtifactContentFile(session, sha256)
	if err != nil {
		return
	}
	if err := f.files().Remove(file); err != nil && !errors.Is(err, fs.ErrNotExist) {
		f.logRelay("could not delete the artifact content %s: %v", file, err)
	}
}

// namedContent is the hashes the agent.artifact envelopes in the session's
// outbox name. Files that are not complete envelopes are not read.
func namedContent(from files.FS, session string) (map[string]struct{}, error) {
	outbox := filepath.Join(session, "outbox")
	entries, err := from.ReadDir(outbox)
	if errors.Is(err, fs.ErrNotExist) {
		return map[string]struct{}{}, nil
	}
	if err != nil {
		return nil, fmt.Errorf("list %s: %w", outbox, err)
	}

	named := map[string]struct{}{}
	for _, entry := range entries {
		name := entry.Name()
		if strings.HasPrefix(name, ".") || !strings.HasSuffix(name, ".json") {
			continue
		}
		raw, err := from.ReadFile(filepath.Join(outbox, name))
		if errors.Is(err, fs.ErrNotExist) || errors.Is(err, files.ErrLinked) {
			continue
		}
		if err != nil {
			return nil, fmt.Errorf("read %s: %w", name, err)
		}
		artifact, isArtifact := readArtifact(raw)
		if !isArtifact {
			continue
		}
		for _, ref := range artifact.contents {
			named[ref.sha256] = struct{}{}
		}
	}
	return named, nil
}
