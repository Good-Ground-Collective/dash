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
	sha256Pattern        = regexp.MustCompile(`^[0-9a-f]{64}$`)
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

// ArtifactsDirectory is the folder holding the content files an agent.artifact
// references.
func ArtifactsDirectory(sessionDirectory string) string {
	return filepath.Join(sessionDirectory, "artifacts")
}

// ArtifactFile is the content file named by this lowercase hex SHA-256.
func ArtifactFile(sessionDirectory, sha256 string) (string, error) {
	if !sha256Pattern.MatchString(sha256) {
		return "", fmt.Errorf("%w: sha256 %q", ErrInvalidMailboxID, sha256)
	}

	return filepath.Join(ArtifactsDirectory(sessionDirectory), sha256), nil
}

// SessionDescriptorFile is the optional session.json naming the session's role.
func SessionDescriptorFile(sessionDirectory string) string {
	return filepath.Join(sessionDirectory, "session.json")
}
