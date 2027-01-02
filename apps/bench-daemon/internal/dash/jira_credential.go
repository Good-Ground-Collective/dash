package dash

import (
	"encoding/json"
	"regexp"
	"time"
)

// JiraUnusable is the reason of a Jira answer the bench cannot use: it is not
// the shape of one, lacks what a login needs or holds a character that is not
// plain.
const JiraUnusable = "unusable"

const maxJiraReason = 64

var (
	jiraReasonForm     = regexp.MustCompile(`^[a-z]+(-[a-z]+)*$`)
	jiraTokenForm      = regexp.MustCompile(`^[!-~]+$`)
	jiraCloudIDForm    = regexp.MustCompile(`^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$`)
	jiraSiteForm       = regexp.MustCompile(`^[A-Za-z0-9.-]+$`)
	jiraProjectForm    = regexp.MustCompile(`^[A-Za-z0-9_]*$`)
	jiraRepositoryForm = regexp.MustCompile(`^[A-Za-z0-9._/-]*$`)
	jiraAccountForm    = regexp.MustCompile(`^[A-Za-z0-9:_-]*$`)
)

// JiraCredential is what Dash answers about the Jira of a run's objective:
// either the agents' login on its site with the tracker settings that go with
// it, or Reason, why there is none. Its token is a secret.
type JiraCredential struct {
	Token     string    `json:"token,omitempty"`
	ExpiresAt time.Time `json:"expiresAt,omitzero"`
	CloudID   string    `json:"cloudId,omitempty"`
	Site      string    `json:"site,omitempty"`

	// Project, DiscoveryProject, Repository and RequesterAccountID are empty
	// when Dash names none.
	Project            string `json:"project,omitempty"`
	DiscoveryProject   string `json:"discoveryProject,omitempty"`
	Repository         string `json:"repository,omitempty"`
	RequesterAccountID string `json:"requesterAccountId,omitempty"`

	// Reason is empty for a login.
	Reason string `json:"reason,omitempty"`
}

// UnmarshalJSON reads the answer and never fails, since a run goes on with its
// other logins whatever Dash says of Jira. An answer that cannot be used is
// read as no login, and keeps nothing it held. A reason is kept only when it
// has the form of one of Dash's codes, so that it is safe to print.
func (c *JiraCredential) UnmarshalJSON(raw []byte) error {
	type answer JiraCredential
	var read answer
	err := json.Unmarshal(raw, &read)
	login := JiraCredential(read)

	switch {
	case err == nil && len(login.Reason) <= maxJiraReason && jiraReasonForm.MatchString(login.Reason):
		*c = JiraCredential{Reason: login.Reason}
	case err == nil && login.Reason == "" && login.usable():
		*c = login
	default:
		*c = JiraCredential{Reason: JiraUnusable}
	}
	return nil
}

func (c JiraCredential) usable() bool {
	return !c.ExpiresAt.IsZero() &&
		jiraTokenForm.MatchString(c.Token) &&
		jiraCloudIDForm.MatchString(c.CloudID) &&
		jiraSiteForm.MatchString(c.Site) &&
		jiraProjectForm.MatchString(c.Project) &&
		jiraProjectForm.MatchString(c.DiscoveryProject) &&
		jiraRepositoryForm.MatchString(c.Repository) &&
		jiraAccountForm.MatchString(c.RequesterAccountID)
}

// JiraLogin is the run's Jira login, nil when it was answered none.
func (r RunCredentials) JiraLogin() *JiraCredential {
	if r.Jira == nil || r.Jira.Reason != "" {
		return nil
	}
	return r.Jira
}
