package mailbox

import (
	"strings"
	"testing"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

func TestRefusalAnswerCarriesTheIssuesDashFound(t *testing.T) {
	answer := refusalAnswer("q", "s", "malformed", []dash.HeartbeatIssue{{Path: "payload.artifacts.0.artifactId", Message: "Not an artifact this key made."}})

	want := []standards.AgentAnswerV1PayloadIssuesElem{{Path: "payload.artifacts.0.artifactId", Message: "Not an artifact this key made."}}
	if diff := cmp.Diff(want, answer.Payload.Issues); diff != "" {
		t.Errorf("issues mismatch (-want +got):\n%s", diff)
	}
}

func TestRefusalAnswerCarriesTheReasonWhenDashNamedNoIssues(t *testing.T) {
	answer := refusalAnswer("q", "s", "id-in-use", nil)

	want := []standards.AgentAnswerV1PayloadIssuesElem{{Message: "id-in-use"}}
	if diff := cmp.Diff(want, answer.Payload.Issues); diff != "" {
		t.Errorf("issues mismatch (-want +got):\n%s", diff)
	}
}

func TestRefusalAnswerStaysWithinTheSchemaLimits(t *testing.T) {
	issues := make([]dash.HeartbeatIssue, maxRefusalIssues+5)
	for i := range issues {
		issues[i] = dash.HeartbeatIssue{Path: strings.Repeat("p", maxRefusalPath+1), Message: strings.Repeat("m", maxRefusalMessage+1)}
	}

	got := refusalAnswer("q", "s", "", issues).Payload.Issues

	if len(got) != maxRefusalIssues {
		t.Errorf("issues = %d, want at most %d", len(got), maxRefusalIssues)
	}
	if len(got[0].Path) != maxRefusalPath || len(got[0].Message) != maxRefusalMessage {
		t.Errorf("first issue lengths = %d and %d, want %d and %d", len(got[0].Path), len(got[0].Message), maxRefusalPath, maxRefusalMessage)
	}
}
