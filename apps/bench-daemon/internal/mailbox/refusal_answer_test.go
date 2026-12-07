package mailbox

import (
	"strings"
	"testing"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

func TestRefusalAnswerIssues(t *testing.T) {
	tests := []struct {
		name   string
		reason string
		issues []dash.HeartbeatIssue
		want   []standards.AgentAnswerV1PayloadIssuesElem
	}{
		{
			"the issues Dash found",
			"malformed",
			[]dash.HeartbeatIssue{{Path: "payload.artifacts.0.artifactId", Message: "Not an artifact this key made."}},
			[]standards.AgentAnswerV1PayloadIssuesElem{{Path: "payload.artifacts.0.artifactId", Message: "Not an artifact this key made."}},
		},
		{
			"the reason code when Dash named no issues",
			"unknown-kind",
			nil,
			[]standards.AgentAnswerV1PayloadIssuesElem{{Message: "unknown-kind"}},
		},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			got := refusalAnswer("q", "s", test.reason, test.issues).Payload.Issues

			if diff := cmp.Diff(test.want, got); diff != "" {
				t.Errorf("refusalAnswer(%q, %v) issues mismatch (-want +got):\n%s", test.reason, test.issues, diff)
			}
		})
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

func TestRefusalLimitsCountUTF16CodeUnits(t *testing.T) {
	if got := clip("ab😀c", 3); got != "ab" {
		t.Errorf("clip = %q, want %q: the emoji takes two code units and must not be split", got, "ab")
	}
	if !validSessionID(strings.Repeat("s", maxSessionID)) {
		t.Error("a 256-character session id was refused")
	}
	if validSessionID(strings.Repeat("s", maxSessionID+1)) || validSessionID("") {
		t.Error("a session id an agent.answer cannot carry was accepted")
	}
}
