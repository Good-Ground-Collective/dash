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

var errNoGitHubToken = errors.New("the answer holds no GitHub token")

// folderKeeper holds a run's folder for as long as the run lives. For a run with
// GitHub it keeps a current token in the folder's token file.
type folderKeeper struct {
	supervisor *Supervisor
	taskID     string
	claimID    string
	identity   runIdentity

	// secrets, written and expiresAt belong to the refreshing goroutine once
	// start has run. written is the token the file holds, empty when the run has
	// none.
	secrets   []string
	written   string
	expiresAt time.Time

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

// openRunFolder makes the run's own folder in parent, with the run's GitHub
// token in it when it has one, and notes the folder in identity.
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
		revoked:    make(chan struct{}),
	}

	github := identity.credentials.GitHub
	if github == nil {
		if identity.work == dash.WorkPersonal {
			s.say("task %s: this run has no GitHub access", task.TaskID)
		}
		return keeper, nil
	}
	if err := folder.WriteToken(github.Token); err != nil {
		return nil, errors.Join(err, folder.Remove())
	}
	keeper.written, keeper.expiresAt = github.Token, github.ExpiresAt
	return keeper, nil
}

// start refreshes the token of a run with GitHub in the background until ctx
// ends, the lease is lost, the credentials are revoked or release or revoke is
// called.
func (k *folderKeeper) start(ctx context.Context) {
	if k.identity.credentials.GitHub == nil {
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

// keep looks at the token's expiry on each tick and replaces a token that is
// about to run out. A refresh that fails, or leaves the run with a token still
// about to run out or with none, is tried again after a growing wait. A failure
// says nothing of its cause in the log.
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

		if !k.isDue() {
			timer.Reset(every)
			continue
		}

		err := k.refresh(ctx)
		if errors.Is(err, dash.ErrCredentialsRevoked) {
			k.removeRevokedToken()
			close(k.revoked)
			return
		}
		if ctx.Err() != nil || errors.Is(err, dash.ErrTaskLeaseLost) {
			return
		}
		if err != nil {
			k.supervisor.say("task %s: could not refresh the GitHub token, will try again", k.taskID)
		}
		if err == nil && !k.isDue() {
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

// isDue says whether the run needs another token: it has none, or the one it has
// is about to run out.
func (k *folderKeeper) isDue() bool {
	before := agentTokenRefreshBefore
	if k.identity.work == dash.WorkPersonal {
		before = personalTokenRefreshBefore
	}
	return k.written == "" || k.expiresAt.Sub(k.supervisor.now()) < before
}

// refresh fetches the run's credentials again and takes only the GitHub token,
// since the Claude token is fixed for a runner's life. An answer for other work
// is refused.
func (k *folderKeeper) refresh(ctx context.Context) error {
	call, cancel := context.WithTimeout(ctx, callTimeout)
	defer cancel()

	credentials, err := k.supervisor.Link.RunCredentials(call, k.taskID, k.claimID)
	if err != nil {
		return err
	}
	if !k.identity.answers(credentials) {
		return errOtherWork
	}
	if credentials.GitHub != nil {
		return k.take(*credentials.GitHub)
	}
	if k.identity.work == dash.WorkPersonal {
		return k.dropToken()
	}
	return errNoGitHubToken
}

// take puts the token in the token file. It is masked before the runner can
// read it, and a token the file already holds is left there.
func (k *folderKeeper) take(github dash.GitHubCredential) error {
	if github.Token == k.written {
		k.expiresAt = github.ExpiresAt
		return nil
	}

	if !slices.Contains(k.secrets, github.Token) {
		k.secrets = append(k.secrets, github.Token)
	}
	replacer := k.supervisor.Masker.Protect(k.secrets)
	k.masking.Store(&replacer)

	if err := k.identity.folder.WriteToken(github.Token); err != nil {
		return err
	}
	if k.written == "" {
		k.supervisor.say("task %s: GitHub access is back", k.taskID)
	}
	k.written = github.Token
	k.expiresAt = github.ExpiresAt
	return nil
}

// dropToken removes the token of a person who no longer has GitHub to give the
// run, so that the run goes on without it.
func (k *folderKeeper) dropToken() error {
	if k.written == "" {
		return nil
	}
	if err := k.identity.folder.RemoveToken(); err != nil {
		return err
	}
	k.written = ""
	k.supervisor.say("task %s: this run has no GitHub access any more", k.taskID)
	return nil
}
