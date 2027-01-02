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
	jiraCloudID = "1b4e28ba-2fa1-11d2-883f-0016d3cca427"
	jiraFields  = `"token":"jira-test.value_1=","expiresAt":"2030-01-01T02:00:00Z","cloudId":"` + jiraCloudID + `","site":"acme.atlassian.net"`
)

func answerWithJira(jira string) string {
	return `{"work":"personal","restricted":false,` + claudeAnswer + `,` + githubAnswer + `,"jira":` + jira + `}`
}

func TestRunCredentialsReadsTheJiraAnswer(t *testing.T) {
	login := dash.JiraCredential{
		Token: "jira-test.value_1=", ExpiresAt: time.Date(2030, 1, 1, 2, 0, 0, 0, time.UTC),
		CloudID: jiraCloudID, Site: "acme.atlassian.net",
	}
	full := login
	full.Project, full.DiscoveryProject, full.Repository = "ABC", "IDEA", "acme/widgets"
	full.RequesterAccountID = "712020:1b4e28ba-2fa1"

	cases := map[string]struct {
		jira      string
		want      *dash.JiraCredential
		wantLogin bool
	}{
		"a login with every setting": {
			jira: `{` + jiraFields + `,"project":"ABC","discoveryProject":"IDEA","repository":"acme/widgets","requesterAccountId":"712020:1b4e28ba-2fa1"}`,
			want: &full, wantLogin: true,
		},
		"a login with null settings": {
			jira: `{` + jiraFields + `,"project":null,"discoveryProject":null,"repository":null,"requesterAccountId":null}`,
			want: &login, wantLogin: true,
		},
		"a reason": {jira: `{"reason":"app-login-expired"}`, want: &dash.JiraCredential{Reason: "app-login-expired"}},
		"a null":   {jira: `null`},
	}
	for name, test := range cases {
		t.Run(name, func(t *testing.T) {
			client, _ := tasksServer(t, http.StatusOK, answerWithJira(test.jira))

			got, err := client.RunCredentials(t.Context(), "bench-7", "key", "task-1", "claim-1")
			if err != nil {
				t.Fatalf("RunCredentials() with jira %s failed: %v", test.jira, err)
			}

			if diff := cmp.Diff(test.want, got.Jira); diff != "" {
				t.Errorf("jira %s (-want +got):\n%s", test.jira, diff)
			}
			if has := got.JiraLogin() != nil; has != test.wantLogin {
				t.Errorf("JiraLogin() with jira %s is there: %t, want %t", test.jira, has, test.wantLogin)
			}
		})
	}
}

func TestRunCredentialsKeepsTheOtherLoginsBesideAnUnusableJiraAnswer(t *testing.T) {
	replaced := func(old, new string) string { return `{` + strings.Replace(jiraFields, old, new, 1) + `}` }
	cases := map[string]string{
		"a string":                           `"jira-test-value"`,
		"a number":                           `7`,
		"an array":                           `[]`,
		"an empty object":                    `{}`,
		"a token that is a number":           replaced(`"jira-test.value_1="`, `12`),
		"an expiry that is no time":          replaced(`2030-01-01T02:00:00Z`, `soon`),
		"no token":                           replaced(`jira-test.value_1=`, ``),
		"no expiry":                          replaced(`"expiresAt":"2030-01-01T02:00:00Z",`, ``),
		"no cloud id":                        replaced(jiraCloudID, ``),
		"a cloud id that is no id":           replaced(jiraCloudID, `acme`),
		"no site":                            replaced(`acme.atlassian.net`, ``),
		"a site with a path":                 replaced(`acme.atlassian.net`, `acme.atlassian.net/x`),
		"a token with a newline":             replaced(`jira-test.value_1=`, `jira\nvalue`),
		"a project with a quote":             `{` + jiraFields + `,"project":"A\"B"}`,
		"a discovery project with a newline": `{` + jiraFields + `,"discoveryProject":"A\nrepo: b"}`,
		"a repository with a space":          `{` + jiraFields + `,"repository":"acme/a b"}`,
		"an account id with a newline":       `{` + jiraFields + `,"requesterAccountId":"a\nb"}`,
		"a reason that is no code":           `{"reason":"jira-test value"}`,
		"a reason that is too long":          `{"reason":"` + strings.Repeat("a", 65) + `"}`,
	}
	for name, jira := range cases {
		t.Run(name, func(t *testing.T) {
			client, _ := tasksServer(t, http.StatusOK, answerWithJira(jira))

			got, err := client.RunCredentials(t.Context(), "bench-7", "key", "task-1", "claim-1")
			if err != nil {
				t.Fatalf("RunCredentials() with jira %s failed: %v", jira, err)
			}

			if diff := cmp.Diff(&dash.JiraCredential{Reason: dash.JiraUnusable}, got.Jira); diff != "" {
				t.Errorf("jira %s (-want +got):\n%s", jira, diff)
			}
			if got.GitHub == nil || got.Claude.Token == "" {
				t.Errorf("RunCredentials() with jira %s: GitHub = %+v, Claude token empty: %t; want a GitHub login and a Claude token",
					jira, got.GitHub, got.Claude.Token == "")
			}
		})
	}
}
