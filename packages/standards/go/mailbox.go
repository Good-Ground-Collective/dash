package standards

import (
	"errors"
	"fmt"
	"path/filepath"
	"regexp"
	"strings"
)

// ErrNoMailboxRoot means neither the environment nor home names a place to keep mailboxes.
var ErrNoMailboxRoot = errors.New("no mailbox root")

// ErrInvalidMailboxID means a session or file ID is empty or, for a file ID, holds a character a filename cannot.
var ErrInvalidMailboxID = errors.New("invalid mailbox id")

var (
	unsafeStemCharacters = regexp.MustCompile(`[^A-Za-z0-9_-]`)
	fileIDPattern        = regexp.MustCompile(`^[A-Za-z0-9_-]+$`)
	readerNamePattern    = regexp.MustCompile(`^[a-z0-9-]+$`)
	contentHashPattern   = regexp.MustCompile(`^[0-9a-f]{64}$`)
	inboxFileNamePattern = regexp.MustCompile(`^[A-Za-z0-9_-]+(\.answer|\.v[0-9]+\.status|\.comment)\.json$`)
)

// MailboxRoot finds the folder all sessions' mailboxes sit in: an absolute
// AGENTIC_STATE_DIR, else agentic inside an absolute XDG_STATE_HOME, else
// agentic in .local/state under home. A relative value is ignored, and macOS
// and Linux resolve it the same way. getenv reads the environment.
func MailboxRoot(getenv func(string) string, home string) (string, error) {
	if override := getenv("AGENTIC_STATE_DIR"); strings.HasPrefix(override, "/") {
		return override, nil
	}
	if stateHome := getenv("XDG_STATE_HOME"); strings.HasPrefix(stateHome, "/") {
		return filepath.Join(stateHome, "agentic"), nil
	}
	if !strings.HasPrefix(home, "/") {
		return "", fmt.Errorf("%w: set an absolute AGENTIC_STATE_DIR or XDG_STATE_HOME, or give an absolute home", ErrNoMailboxRoot)
	}

	return filepath.Join(home, ".local", "state", "agentic"), nil
}

// SessionStem returns the session ID with every character outside
// [A-Za-z0-9_-] replaced by an underscore.
func SessionStem(sessionID string) string {
	return unsafeStemCharacters.ReplaceAllString(sessionID, "_")
}

// SessionDirectory is the folder holding one session's mailbox under root.
func SessionDirectory(root, sessionID string) (string, error) {
	if sessionID == "" {
		return "", fmt.Errorf("%w: empty session id", ErrInvalidMailboxID)
	}

	return filepath.Join(root, SessionStem(sessionID)), nil
}

// OutboxFile is the file holding the envelope with this ID, which the agent
// writes for Dash to read.
func OutboxFile(sessionDirectory, envelopeID string) (string, error) {
	if !fileIDPattern.MatchString(envelopeID) {
		return "", fmt.Errorf("%w: envelope id %q", ErrInvalidMailboxID, envelopeID)
	}

	return filepath.Join(sessionDirectory, "outbox", envelopeID+".json"), nil
}

// AnswerFile is the file holding the answer to the question with this ID,
// which Dash writes for the agent to read.
func AnswerFile(sessionDirectory, questionID string) (string, error) {
	if !fileIDPattern.MatchString(questionID) {
		return "", fmt.Errorf("%w: question id %q", ErrInvalidMailboxID, questionID)
	}

	return filepath.Join(sessionDirectory, "inbox", questionID+".answer.json"), nil
}

// StopFile is the file holding the stop request with this envelope ID, which
// Dash writes for the agent to read.
func StopFile(sessionDirectory, envelopeID string) (string, error) {
	if !fileIDPattern.MatchString(envelopeID) {
		return "", fmt.Errorf("%w: envelope id %q", ErrInvalidMailboxID, envelopeID)
	}

	return filepath.Join(sessionDirectory, "inbox", envelopeID+".stop.json"), nil
}

// CommentFile is the file holding the artifact.comment with this envelope ID,
// which Dash writes for the agent to read.
func CommentFile(sessionDirectory, envelopeID string) (string, error) {
	if !fileIDPattern.MatchString(envelopeID) {
		return "", fmt.Errorf("%w: envelope id %q", ErrInvalidMailboxID, envelopeID)
	}

	return filepath.Join(sessionDirectory, "inbox", envelopeID+".comment.json"), nil
}

// StatusFile is the file holding the verdict on one version of an artifact,
// which Dash writes for the agent to read. A later verdict for the same version
// replaces it.
func StatusFile(sessionDirectory, artifactID string, version int) (string, error) {
	if !fileIDPattern.MatchString(artifactID) {
		return "", fmt.Errorf("%w: artifact id %q", ErrInvalidMailboxID, artifactID)
	}
	if version < 1 {
		return "", fmt.Errorf("%w: artifact version %d", ErrInvalidMailboxID, version)
	}

	return filepath.Join(sessionDirectory, "inbox", fmt.Sprintf("%s.v%d.status.json", artifactID, version)), nil
}

// RefusedArtifactFile is the record of Dash's refusal of one version of an
// artifact, a dot-file in the artifacts folder so nothing reads it as content.
func RefusedArtifactFile(sessionDirectory, artifactID string, version int) (string, error) {
	if !fileIDPattern.MatchString(artifactID) {
		return "", fmt.Errorf("%w: artifact id %q", ErrInvalidMailboxID, artifactID)
	}
	if version < 1 {
		return "", fmt.Errorf("%w: artifact version %d", ErrInvalidMailboxID, version)
	}

	return filepath.Join(ArtifactsDirectory(sessionDirectory), fmt.Sprintf(".%s.v%d.refused.json", artifactID, version)), nil
}

// RefusedNoteFile is the record of Mission Control's refusal of one note, a
// dot-file in the notes folder so nothing reads it as a note. It holds
// `{ noteId, reason, issues }`, the `refused-note` contract defined by
// schemas/contracts/refused-note.v1.json.
func RefusedNoteFile(sessionDirectory, noteID string) (string, error) {
	if !fileIDPattern.MatchString(noteID) {
		return "", fmt.Errorf("%w: note id %q", ErrInvalidMailboxID, noteID)
	}

	return filepath.Join(sessionDirectory, "notes", "."+noteID+".refused.json"), nil
}

// ArtifactsDirectory is the folder holding the content files an agent.artifact
// references.
func ArtifactsDirectory(sessionDirectory string) string {
	return filepath.Join(sessionDirectory, "artifacts")
}

// ArtifactContentFile is the file holding the artifact content whose lowercase
// hex sha256 digest this is, which the agent writes beside its outbox for
// forwarders to upload before they send the envelope that names it.
func ArtifactContentFile(sessionDirectory, sha256 string) (string, error) {
	if !contentHashPattern.MatchString(sha256) {
		return "", fmt.Errorf("%w: content hash %q", ErrInvalidMailboxID, sha256)
	}

	return filepath.Join(ArtifactsDirectory(sessionDirectory), sha256), nil
}

// InboxFile is the file Dash's message for the agent is written to, named as
// Mission Control names it: `<questionId>.answer.json`,
// `<artifactId>.v<version>.status.json` or `<commentId>.comment.json`.
func InboxFile(sessionDirectory, fileName string) (string, error) {
	if !inboxFileNamePattern.MatchString(fileName) {
		return "", fmt.Errorf("%w: inbox file name %q", ErrInvalidMailboxID, fileName)
	}

	return filepath.Join(sessionDirectory, "inbox", fileName), nil
}

// ServicesDirectory is the folder where a boxed agent and the daemon exchange
// service requests and replies. No forwarder reads it.
func ServicesDirectory(sessionDirectory string) string {
	return filepath.Join(sessionDirectory, "services")
}

// ServiceRequestFile is the file holding the sandbox.service-request with this
// envelope ID, which the agent writes for the daemon to read.
func ServiceRequestFile(sessionDirectory, requestID string) (string, error) {
	if !fileIDPattern.MatchString(requestID) {
		return "", fmt.Errorf("%w: request id %q", ErrInvalidMailboxID, requestID)
	}

	return filepath.Join(ServicesDirectory(sessionDirectory), requestID+".request.json"), nil
}

// ServiceReplyFile is the file holding the sandbox.service-reply to the request
// with this envelope ID, which the daemon writes for the agent to read.
func ServiceReplyFile(sessionDirectory, requestID string) (string, error) {
	if !fileIDPattern.MatchString(requestID) {
		return "", fmt.Errorf("%w: request id %q", ErrInvalidMailboxID, requestID)
	}

	return filepath.Join(ServicesDirectory(sessionDirectory), requestID+".reply.json"), nil
}

// SessionDescriptorFile is the optional session.json naming the session's role.
func SessionDescriptorFile(sessionDirectory string) string {
	return filepath.Join(sessionDirectory, "session.json")
}

// ReadersDirectory is the folder under root holding one lease file per mailbox
// reader. A session stem never contains a dot, so it cannot be a session folder.
func ReadersDirectory(root string) string {
	return filepath.Join(root, "readers.d")
}

// ReaderFile is the lease file of the reader with this name, such as
// hooks-relay or bench-daemon.
func ReaderFile(root, reader string) (string, error) {
	if !readerNamePattern.MatchString(reader) {
		return "", fmt.Errorf("%w: reader name %q", ErrInvalidMailboxID, reader)
	}

	return filepath.Join(ReadersDirectory(root), reader+".json"), nil
}

// ReaderLease is the content of a reader's lease file. A writer treats any
// lease whose ExpiresAt is in the future as a reader being present. PID is
// informational: the process that wrote the lease, which may have exited since.
// Freshness is judged by ExpiresAt alone.
type ReaderLease struct {
	Reader    string `json:"reader"`
	PID       int    `json:"pid"`
	RenewedAt string `json:"renewedAt"`
	ExpiresAt string `json:"expiresAt"`
}
