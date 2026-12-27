package dash_test

import (
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
)

const (
	claudeAnswer = `"claude":{"tokenId":"claude-1","token":"claude-test-value"}`
	githubAnswer = `"github":{"token":"github-test-value","expiresAt":"2030-01-01T01:00:00Z","login":"octocat"}`
)

func TestRunCredentialsReadsEachAnswer(t *testing.T) {
	expiresAt := time.Date(2030, 1, 1, 1, 0, 0, 0, time.UTC)
	claude := dash.ClaudeCredential{TokenID: "claude-1", Token: "claude-test-value"}
	cases := map[string]struct {
		answer string
		want   dash.RunCredentials
	}{
		"a personal run with GitHub": {
			answer: `{"work":"personal","restricted":true,` + claudeAnswer + `,` + githubAnswer + `}`,
			want: dash.RunCredentials{
				Work: dash.WorkPersonal, Restricted: true, Claude: claude,
				GitHub: &dash.GitHubCredential{Token: "github-test-value", Login: "octocat", ExpiresAt: expiresAt},
			},
		},
		"a personal run without GitHub": {
			answer: `{"work":"personal","restricted":false,` + claudeAnswer + `,"github":null}`,
			want:   dash.RunCredentials{Work: dash.WorkPersonal, Claude: claude},
		},
		"an agent run": {
			answer: `{"work":"agent","restricted":true,` + claudeAnswer +
				`,"github":{"token":"github-test-value","expiresAt":"2030-01-01T01:00:00Z","slug":"acme-agent","botLogin":"acme-agent[bot]"},"name":"Scout","persona":null,"plugins":["flight-rules"]}`,
			want: dash.RunCredentials{
				Work: dash.WorkAgent, Restricted: true, Claude: claude, Name: "Scout", Plugins: []string{"flight-rules"},
				GitHub: &dash.GitHubCredential{Token: "github-test-value", Slug: "acme-agent", ExpiresAt: expiresAt},
			},
		},
		"an agent run from an older Mission Control": {
			answer: `{` + claudeAnswer + `,"github":null,"name":"Scout","persona":null,"plugins":[]}`,
			want:   dash.RunCredentials{Claude: claude, Name: "Scout", Plugins: []string{}},
		},
	}
	for name, test := range cases {
		t.Run(name, func(t *testing.T) {
			client, _ := tasksServer(t, http.StatusOK, test.answer)

			got, err := client.RunCredentials(t.Context(), "bench-7", "key", "task-1", "claim-1")
			if err != nil {
				t.Fatalf("RunCredentials() for %s failed: %v", test.answer, err)
			}

			if diff := cmp.Diff(test.want, got); diff != "" {
				t.Errorf("RunCredentials() for %s (-want +got):\n%s", test.answer, diff)
			}
		})
	}
}

func TestRunCredentialsRefusesAMalformedAnswer(t *testing.T) {
	personal := `{"work":"personal","restricted":false,`
	cases := map[string]string{
		"no restricted flag":          `{"work":"personal",` + claudeAnswer + `,` + githubAnswer + `}`,
		"a null restricted flag":      `{"work":"personal","restricted":null,` + claudeAnswer + `,"github":null}`,
		"no Claude token":             personal + `"claude":{"tokenId":"claude-1","token":""},` + githubAnswer + `}`,
		"no Claude token id":          personal + `"claude":{"token":"claude-test-value"},"github":null}`,
		"no GitHub token":             personal + claudeAnswer + `,"github":{"expiresAt":"2030-01-01T01:00:00Z","login":"octocat"}}`,
		"no GitHub expiry":            personal + claudeAnswer + `,"github":{"token":"github-test-value","login":"octocat"}}`,
		"no GitHub login":             personal + claudeAnswer + `,"github":{"token":"github-test-value","expiresAt":"2030-01-01T01:00:00Z"}}`,
		"an unknown work":             `{"work":"robot","restricted":false,` + claudeAnswer + `,"github":null,"name":"Scout"}`,
		"an agent with no name":       `{"work":"agent","restricted":false,` + claudeAnswer + `,` + githubAnswer + `}`,
		"an agent with no slug":       `{"work":"agent","restricted":false,"name":"Scout",` + claudeAnswer + `,` + githubAnswer + `}`,
		"no work and no name":         `{` + claudeAnswer + `,"github":null}`,
		"an answer that is no object": `[]`,
	}
	for name, answer := range cases {
		t.Run(name, func(t *testing.T) {
			client, _ := tasksServer(t, http.StatusOK, answer)

			got, err := client.RunCredentials(t.Context(), "bench-7", "key", "task-1", "claim-1")

			if err == nil {
				t.Fatalf("RunCredentials() for %s succeeded, want an error", answer)
			}
			if diff := cmp.Diff(dash.RunCredentials{}, got); diff != "" {
				t.Errorf("RunCredentials() for %s answered credentials with its error (-want +got):\n%s", answer, diff)
			}
			if strings.Contains(err.Error(), "test-value") {
				t.Errorf("RunCredentials() for %s put a token in its error: %v", answer, err)
			}
		})
	}
}
