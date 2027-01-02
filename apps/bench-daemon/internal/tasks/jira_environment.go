package tasks

import "strings"

// jiraEnvironment are the variables that give flight-rules the run's Jira.
// Every run is told where its token file is, login or not: flight-rules looks
// no further than that file, so a run with no login is refused rather than
// given one saved on the bench. The rest is set for a run with a login.
func (r *runIdentity) jiraEnvironment(tokenPath string) []string {
	env := []string{"JIRA_OAUTH_TOKEN_FILE=" + tokenPath}
	jira := r.credentials.JiraLogin()
	if jira == nil {
		return env
	}

	env = append(env, "JIRA_CLOUD_ID="+jira.CloudID, "JIRA_HOST="+jira.Site)
	if jira.RequesterAccountID != "" {
		env = append(env, "JIRA_REPORTER_ACCOUNT_ID="+jira.RequesterAccountID)
	}
	return env
}

// isAtlassian says whether the variable is one an Atlassian login is given in,
// to flight-rules or to another tool.
func isAtlassian(name string) bool {
	return strings.HasPrefix(name, "JIRA_") || strings.HasPrefix(name, "ATLASSIAN_") || strings.HasPrefix(name, "CONFLUENCE_")
}
