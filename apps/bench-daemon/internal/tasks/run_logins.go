package tasks

import (
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
)

// jiraTokenRefreshBefore is how long before a Jira token expires the bench asks
// for the next one, whatever the run's work.
const jiraTokenRefreshBefore = 10 * time.Minute

// runLogin is a login the run started with, whose token is kept in its own file
// of the run's folder.
type runLogin struct {
	// service is whose login it is, as the log names it.
	service string
	file    string
	// dueBefore is how long before the token expires the next one is asked for.
	dueBefore time.Duration
	// answered reads this login from the credentials of a renewal, and is false
	// when they hold none.
	answered func(dash.RunCredentials) (token string, expiresAt time.Time, ok bool)
	// keeps says whether the file stays when a renewal holds no login, given the
	// expiry of the token in it.
	keeps func(now, expiresAt time.Time) bool

	// written is the token the file holds, empty once it has been removed.
	written   string
	expiresAt time.Time
}

// isDue says whether the run needs another token of this login: it has none, or
// the one it has is about to run out.
func (l *runLogin) isDue(now time.Time) bool {
	return l.written == "" || l.expiresAt.Sub(now) < l.dueBefore
}

// loginsOf are the logins the run started with, each to be written to its file.
func loginsOf(identity *runIdentity) []*runLogin {
	var logins []*runLogin
	if github := identity.credentials.GitHub; github != nil {
		logins = append(logins, gitHubLogin(identity.work, *github))
	}
	if jira := identity.credentials.JiraLogin(); jira != nil {
		logins = append(logins, jiraLogin(*jira))
	}
	return logins
}

// gitHubLogin is the run's GitHub token. A person's is asked for earlier than
// an agent's, and is removed as soon as a renewal holds none. An agent's stays.
func gitHubLogin(work string, github dash.GitHubCredential) *runLogin {
	login := &runLogin{
		service:   "GitHub",
		file:      tokenFileName,
		dueBefore: agentTokenRefreshBefore,
		answered: func(credentials dash.RunCredentials) (string, time.Time, bool) {
			if credentials.GitHub == nil {
				return "", time.Time{}, false
			}
			return credentials.GitHub.Token, credentials.GitHub.ExpiresAt, true
		},
		keeps:     func(time.Time, time.Time) bool { return true },
		written:   github.Token,
		expiresAt: github.ExpiresAt,
	}
	if work == dash.WorkPersonal {
		login.dueBefore = personalTokenRefreshBefore
		login.keeps = func(time.Time, time.Time) bool { return false }
	}
	return login
}

// jiraLogin is the run's Jira token. When a renewal holds no login, the token
// stays until it has expired.
func jiraLogin(jira dash.JiraCredential) *runLogin {
	return &runLogin{
		service:   "Jira",
		file:      jiraTokenFileName,
		dueBefore: jiraTokenRefreshBefore,
		answered: func(credentials dash.RunCredentials) (string, time.Time, bool) {
			login := credentials.JiraLogin()
			if login == nil {
				return "", time.Time{}, false
			}
			return login.Token, login.ExpiresAt, true
		},
		keeps:     func(now, expiresAt time.Time) bool { return now.Before(expiresAt) },
		written:   jira.Token,
		expiresAt: jira.ExpiresAt,
	}
}
