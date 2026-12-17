package mailbox

import (
	"cmp"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/atomicfile"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// refusedArtifactIssue is one problem Dash found with an artifact, as the
// refusal record carries it.
type refusedArtifactIssue struct {
	Path    string `json:"path"`
	Message string `json:"message"`
}

// refusedArtifactRecord is the content of the refusal record: why Dash refused
// one version of an artifact, as {"artifactId", "version", "reason", "issues":
// [{"path", "message"}]}.
type refusedArtifactRecord struct {
	ArtifactID string                 `json:"artifactId"`
	Version    int                    `json:"version"`
	Reason     string                 `json:"reason"`
	Issues     []refusedArtifactIssue `json:"issues"`
}

// refuseArtifact leaves the reason Dash refused an agent.artifact where the one
// who published it can read it, in the session's artifacts/ folder (see
// standards.RefusedArtifactFile), and ends the wait for its verdict. A refused
// artifact never gets an artifact.status, so without the record nothing would
// say why. When Dash named no issues the record holds one, with no path, whose
// message is the reason. A later refusal of the same version replaces the
// record.
//
// It writes nothing for an envelope that is not an agent.artifact, or whose
// artifact id, version or session cannot name a record.
func (f *Forwarder) refuseArtifact(file envelopeFile, reason string, issues []dash.HeartbeatIssue) error {
	artifact, ok := readArtifact(file.raw)
	if !ok || !artifact.addressable() {
		return nil
	}
	f.Questions.ArtifactRefused(VerdictKey(artifact.artifactID, artifact.version))

	target, err := standards.RefusedArtifactFile(sessionOf(file.path), artifact.artifactID, artifact.version)
	if err != nil {
		return fmt.Errorf("name the refusal record: %w", err)
	}
	reason = cmp.Or(reason, "refused")
	if len(issues) == 0 {
		issues = []dash.HeartbeatIssue{{Message: reason}}
	}
	record := refusedArtifactRecord{
		ArtifactID: artifact.artifactID,
		Version:    artifact.version,
		Reason:     reason,
		Issues:     make([]refusedArtifactIssue, 0, min(len(issues), maxRefusalIssues)),
	}
	for _, issue := range issues[:min(len(issues), maxRefusalIssues)] {
		record.Issues = append(record.Issues, refusedArtifactIssue{
			Path:    clip(issue.Path, maxRefusalPath),
			Message: clip(issue.Message, maxRefusalMessage),
		})
	}

	content, err := json.Marshal(record)
	if err != nil {
		return fmt.Errorf("encode the refusal record: %w", err)
	}
	if err := atomicfile.Write(target, content, answerMode); err != nil {
		return fmt.Errorf("write the refusal record: %w", err)
	}
	return nil
}

// deleteRefusalRecord deletes the refusal record of an artifact version Dash has
// now taken, so a publisher who corrected and published it again does not
// read the refusal of a version Dash holds. A record that cannot be deleted is
// logged and left.
func (f *Forwarder) deleteRefusalRecord(file envelopeFile, artifact artifactEnvelope) {
	if !artifact.addressable() {
		return
	}
	target, err := standards.RefusedArtifactFile(sessionOf(file.path), artifact.artifactID, artifact.version)
	if err != nil {
		return
	}
	if err := os.Remove(target); err != nil && !errors.Is(err, fs.ErrNotExist) {
		f.logRelay("could not delete the refusal record %s: %v", target, err)
	}
}
