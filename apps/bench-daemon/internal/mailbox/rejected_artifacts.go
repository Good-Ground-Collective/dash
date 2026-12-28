package mailbox

import (
	"encoding/json"
	"errors"
	"fmt"
	"path/filepath"
	"slices"
	"strings"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
)

var errArtifactNeverArrives = errors.New("names an artifact that will never arrive")

func rejectedKey(session, artifactID string) string { return session + "\x00" + artifactID }

// forgetRejected forgets a rejected artifact once the agent has published it
// again and Dash has taken the new version.
func (f *Forwarder) forgetRejected(session, artifactID string) {
	delete(f.rejected, rejectedKey(session, artifactID))
}

// artifactWaiting is true when an agent.artifact for the artifact is waiting in
// the session's outbox, since it may be a corrected version that will arrive.
func (f *Forwarder) artifactWaiting(session, artifactID string) bool {
	entries, err := f.files().ReadDir(filepath.Join(session, "outbox"))
	if err != nil {
		return false
	}
	for _, entry := range entries {
		name := entry.Name()
		if strings.HasPrefix(name, ".") || !strings.HasSuffix(name, ".json") {
			continue
		}
		raw, err := f.files().ReadFile(filepath.Join(session, "outbox", name))
		if err != nil {
			continue
		}
		if artifact, ok := readArtifact(raw); ok && artifact.artifactID == artifactID {
			return true
		}
	}
	return false
}

// noteRejected remembers that an artifact was rejected locally and deleted.
func (f *Forwarder) noteRejected(session, artifactID string) {
	if f.rejected == nil {
		f.rejected = map[string]struct{}{}
	}
	f.rejected[rejectedKey(session, artifactID)] = struct{}{}
}

// refuseGoneArtifacts handles an agent.question that Dash answered 409 for on
// its own. It refuses the question only for artifacts that Dash named as
// missing, that were also rejected here, and that nothing waiting will
// replace, since those will never arrive. An artifact Dash holds at an earlier
// accepted version, or one still on its way, does not count. The refusal is
// written to the question's session inbox, with an issue at each path naming
// such an artifact, and the file is then set aside. A refusal that cannot be
// written is logged and does not stop the set-aside. It answers whether the
// question was refused.
func (f *Forwarder) refuseGoneArtifacts(file envelopeFile, missing []string, ignored map[string]struct{}) bool {
	var question struct {
		Kind    string `json:"kind"`
		Payload struct {
			Artifacts []struct {
				ArtifactID string `json:"artifactId"`
			} `json:"artifacts"`
		} `json:"payload"`
	}
	if err := json.Unmarshal(file.raw, &question); err != nil || question.Kind != "agent.question" {
		return false
	}

	session := sessionOf(file.path)
	var issues []dash.HeartbeatIssue
	for i, named := range question.Payload.Artifacts {
		_, rejected := f.rejected[rejectedKey(session, named.ArtifactID)]
		if rejected && slices.Contains(missing, named.ArtifactID) && !f.artifactWaiting(session, named.ArtifactID) {
			issues = append(issues, dash.HeartbeatIssue{
				Path:    fmt.Sprintf("payload.artifacts.%d.artifactId", i),
				Message: "The artifact will never arrive.",
			})
		}
	}
	if len(issues) == 0 {
		return false
	}

	f.refuseOrLog(file, "artifact-missing", issues)
	f.setAside(file.path, errArtifactNeverArrives, ignored)
	return true
}
