package tasks

import (
	"context"
	"crypto/rand"
	"errors"
	"slices"
	"sync"
	"sync/atomic"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/backoff"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/redact"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const (
	// agentTokenRefreshBefore and personalTokenRefreshBefore are how long before
	// a token expires the bench asks for the next one. A person's token is asked
	// for earlier.
	agentTokenRefreshBefore    = 10 * time.Minute
	personalTokenRefreshBefore = 15 * time.Minute

	defaultTokenCheckEvery = 30 * time.Second
	maxTokenBackoff        = time.Minute
)

var errNoLoginAnswered = errors.New("the answer holds no such login")

// folderKeeper holds a run's folder for as long as the run lives. It keeps a
// current token in the file of each login the run started with.
type folderKeeper struct {
	supervisor *Supervisor
	taskID     string
	claimID    string
	identity   runIdentity

	// secrets and logins belong to the refreshing goroutine once start has run.
	secrets []string
	logins  []*runLogin

	// masking holds the Replacer that covers the latest token until the run
	// takes it.
	masking atomic.Pointer[redact.Replacer]

	// revoked is closed by the refreshing goroutine when a refresh is refused
	// because the run's credentials were revoked.
	revoked chan struct{}

	cancel   context.CancelFunc
	finished sync.WaitGroup
	released sync.Once
}

// openRunFolder makes the run's own folder in parent, with the token of each
// login the run has in it, and notes the folder in identity.
func (s *Supervisor) openRunFolder(task standards.TaskAssignedV1Payload, parent runFolders, identity *runIdentity) (*folderKeeper, error) {
	folder, err := newRunFolder(parent, task.TaskID, rand.Reader)
	if err != nil {
		return nil, err
	}
	if err := folder.Make(); err != nil {
		return nil, errors.Join(err, folder.Remove())
	}
	identity.folder = folder
	keeper := &folderKeeper{
		supervisor: s,
		taskID:     task.TaskID,
		claimID:    task.ClaimID,
		identity:   *identity,
		secrets:    identity.secrets(),
		logins:     loginsOf(identity),
		revoked:    make(chan struct{}),
	}

	for _, login := range keeper.logins {
		if err := folder.WriteToken(login.file, login.written); err != nil {
			return nil, errors.Join(err, folder.Remove())
		}
	}
	s.sayMissingLogins(task.TaskID, identity)
	return keeper, nil
}

// sayMissingLogins says which logins the run starts without, where it was to
// have them.
func (s *Supervisor) sayMissingLogins(taskID string, identity *runIdentity) {
	if identity.credentials.GitHub == nil && identity.work == dash.WorkPersonal {
		s.say("task %s: this run has no GitHub access", taskID)
	}
	if jira := identity.credentials.Jira; jira != nil && identity.credentials.JiraLogin() == nil {
		s.say("task %s: this run has no Jira access: %s", taskID, jira.Reason)
	}
}

// start refreshes the tokens of a run with a login in the background until ctx
// ends, the lease is lost, the credentials are revoked or release or revoke is
// called.
func (k *folderKeeper) start(ctx context.Context) {
	if len(k.logins) == 0 {
		return
	}
	ctx, k.cancel = context.WithCancel(ctx)
	k.finished.Go(func() { k.keep(ctx) })
}

// release stops the refreshing, waits for it and removes the run's folder. Only
// the first call does anything.
func (k *folderKeeper) release() {
	k.released.Do(func() {
		if k.cancel != nil {
			k.cancel()
		}
		k.finished.Wait()
		if err := k.identity.folder.Remove(); err != nil {
			k.supervisor.say("task %s: %v", k.taskID, err)
		}
	})
}

// refreshed answers the Replacer of a refresh the run has not taken yet, or nil.
func (k *folderKeeper) refreshed() *redact.Replacer {
	if k == nil {
		return nil
	}
	return k.masking.Swap(nil)
}

// keep looks at each login's expiry on each tick and, when one is due, fetches
// the credentials again. A refresh that fails, or leaves a login due, is tried
// again after a growing wait. A failure says nothing of its cause in the log.
func (k *folderKeeper) keep(ctx context.Context) {
	every := k.supervisor.tokenCheckEvery()
	timer := time.NewTimer(every)
	defer timer.Stop()

	unhelped := 0
	for {
		select {
		case <-ctx.Done():
			return
		case <-timer.C:
		}

		due := k.dueLogins()
		if len(due) == 0 {
			timer.Reset(every)
			continue
		}

		unrenewed, err := k.refresh(ctx, due)
		if errors.Is(err, dash.ErrCredentialsRevoked) {
			k.removeRevokedTokens()
			close(k.revoked)
			return
		}
		if ctx.Err() != nil || errors.Is(err, dash.ErrTaskLeaseLost) {
			return
		}
		if err != nil {
			unrenewed = due
		}
		for _, login := range unrenewed {
			k.supervisor.say("task %s: could not refresh the %s token, will try again", k.taskID, login.service)
		}
		if len(unrenewed) == 0 && len(k.dueLogins()) == 0 {
			unhelped = 0
			timer.Reset(every)
			continue
		}
		unhelped++
		timer.Reset(refreshWait(unhelped, every))
	}
}

// refreshWait is how long to wait after the unhelped-th refresh in a row that
// did not help. It grows up to maxTokenBackoff and is never shorter than the
// time between checks, which the spread of backoff.Delay would otherwise allow.
func refreshWait(unhelped int, every time.Duration) time.Duration {
	return max(every, backoff.Delay(unhelped, every, max(every, maxTokenBackoff)))
}

// dueLogins are the logins that need another token.
func (k *folderKeeper) dueLogins() []*runLogin {
	now := k.supervisor.now()
	var due []*runLogin
	for _, login := range k.logins {
		if login.isDue(now) {
			due = append(due, login)
		}
	}
	return due
}

// refresh fetches the run's credentials again and takes the token of each login
// the run started with, each on its own. The Claude token is not taken, since
// it is fixed for a runner's life. An answer for other work is refused. It
// answers the logins it could not renew: those whose file could not be changed,
// and those in due that the answer holds no login for.
func (k *folderKeeper) refresh(ctx context.Context, due []*runLogin) (unrenewed []*runLogin, err error) {
	call, cancel := context.WithTimeout(ctx, callTimeout)
	defer cancel()

	credentials, err := k.supervisor.Link.RunCredentials(call, k.taskID, k.claimID)
	if err != nil {
		return nil, err
	}
	if !k.identity.answers(credentials) {
		return nil, errOtherWork
	}

	for _, login := range k.logins {
		renewErr := k.renew(login, credentials)
		if renewErr != nil && (!errors.Is(renewErr, errNoLoginAnswered) || slices.Contains(due, login)) {
			unrenewed = append(unrenewed, login)
		}
	}
	return unrenewed, nil
}

// renew applies what the credentials say of one login to its file.
func (k *folderKeeper) renew(login *runLogin, credentials dash.RunCredentials) error {
	token, expiresAt, ok := login.answered(credentials)
	switch {
	case ok:
		return k.take(login, token, expiresAt)
	case login.written != "" && login.keeps(k.supervisor.now(), login.expiresAt):
		return errNoLoginAnswered
	default:
		return k.drop(login)
	}
}

// take puts the token in the login's file. It is masked before the runner can
// read it, and a token the file already holds is left there.
func (k *folderKeeper) take(login *runLogin, token string, expiresAt time.Time) error {
	if token == login.written {
		login.expiresAt = expiresAt
		return nil
	}

	if !slices.Contains(k.secrets, token) {
		k.secrets = append(k.secrets, token)
	}
	replacer := k.supervisor.Masker.Protect(k.secrets)
	k.masking.Store(&replacer)

	if err := k.identity.folder.WriteToken(login.file, token); err != nil {
		return err
	}
	if login.written == "" {
		k.supervisor.say("task %s: %s access is back", k.taskID, login.service)
	}
	login.written = token
	login.expiresAt = expiresAt
	return nil
}

// drop removes the file of a login Dash no longer gives the run, so that the run
// goes on without it.
func (k *folderKeeper) drop(login *runLogin) error {
	if login.written == "" {
		return nil
	}
	if err := k.identity.folder.RemoveToken(login.file); err != nil {
		return err
	}
	login.written = ""
	k.supervisor.say("task %s: this run has no %s access any more", k.taskID, login.service)
	return nil
}
