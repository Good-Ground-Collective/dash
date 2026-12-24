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
	// tokenRefreshBefore is how long before a token expires the bench asks for
	// the next one.
	tokenRefreshBefore = 10 * time.Minute

	defaultTokenCheckEvery = 30 * time.Second
	maxTokenBackoff        = time.Minute
)

var errNoGitHubToken = errors.New("the answer holds no GitHub token")

// tokenKeeper keeps a current GitHub token in a run's token file for as long as
// the run lives. A nil tokenKeeper, for a run with no GitHub identity, does
// nothing.
type tokenKeeper struct {
	supervisor *Supervisor
	taskID     string
	claimID    string
	file       tokenFile

	// secrets, written and expiresAt belong to the refreshing goroutine once
	// start has run. written is the token the file holds.
	secrets   []string
	written   string
	expiresAt time.Time

	// masking holds the Replacer that covers the latest token until the run
	// takes it.
	masking atomic.Pointer[redact.Replacer]

	cancel   context.CancelFunc
	finished sync.WaitGroup
	released sync.Once
}

// keepGitHubToken writes the run's GitHub token to a token file of the run's
// own, and names that file in the agent's environment. The path goes nowhere
// else.
func (s *Supervisor) keepGitHubToken(task standards.TaskAssignedV1Payload, stateDir string, agent *agentRun) (*tokenKeeper, error) {
	if agent == nil || agent.credentials.GitHub == nil {
		return nil, nil
	}
	file, err := newTokenFile(stateDir, task.TaskID, rand.Reader)
	if err != nil {
		return nil, err
	}
	github := agent.credentials.GitHub
	if err := file.Write(github.Token); err != nil {
		return nil, errors.Join(err, file.Remove())
	}

	agent.tokenPath = file.Path()
	return &tokenKeeper{
		supervisor: s,
		taskID:     task.TaskID,
		claimID:    task.ClaimID,
		file:       file,
		secrets:    agent.secrets(),
		written:    github.Token,
		expiresAt:  github.ExpiresAt,
	}, nil
}

// start refreshes the token in the background until ctx ends, the lease is lost
// or release is called.
func (k *tokenKeeper) start(ctx context.Context) {
	if k == nil {
		return
	}
	ctx, k.cancel = context.WithCancel(ctx)
	k.finished.Go(func() { k.keep(ctx) })
}

// release stops the refreshing, waits for it and removes the run's token file
// and folder. Only the first call does anything.
func (k *tokenKeeper) release() {
	if k == nil {
		return
	}
	k.released.Do(func() {
		if k.cancel != nil {
			k.cancel()
		}
		k.finished.Wait()
		if err := k.file.Remove(); err != nil {
			k.supervisor.say("task %s: %v", k.taskID, err)
		}
	})
}

// refreshed answers the Replacer of a refresh the run has not taken yet, or nil.
func (k *tokenKeeper) refreshed() *redact.Replacer {
	if k == nil {
		return nil
	}
	return k.masking.Swap(nil)
}

// keep looks at the token's expiry on each tick and replaces a token that is
// about to run out. A failure says nothing of its cause in the log, and is
// tried again after a growing wait.
func (k *tokenKeeper) keep(ctx context.Context) {
	every := k.supervisor.tokenCheckEvery()
	timer := time.NewTimer(every)
	defer timer.Stop()

	failures := 0
	for {
		select {
		case <-ctx.Done():
			return
		case <-timer.C:
		}

		if k.expiresAt.Sub(k.supervisor.now()) >= tokenRefreshBefore {
			timer.Reset(every)
			continue
		}

		err := k.refresh(ctx)
		switch {
		case ctx.Err() != nil || errors.Is(err, dash.ErrTaskLeaseLost):
			return
		case err != nil:
			failures++
			k.supervisor.say("task %s: could not refresh the GitHub token, will try again", k.taskID)
			timer.Reset(backoff.Delay(failures, every, max(every, maxTokenBackoff)))
		default:
			failures = 0
			timer.Reset(every)
		}
	}
}

// refresh fetches the run's credentials again and takes only the GitHub token,
// since the Claude token is fixed for a runner's life. The token is masked
// before the runner can read it, and a token the file already holds is left
// there.
func (k *tokenKeeper) refresh(ctx context.Context) error {
	call, cancel := context.WithTimeout(ctx, callTimeout)
	defer cancel()

	credentials, err := k.supervisor.Link.RunCredentials(call, k.taskID, k.claimID)
	if err != nil {
		return err
	}
	github := credentials.GitHub
	if github == nil {
		return errNoGitHubToken
	}
	if github.Token == k.written {
		k.expiresAt = github.ExpiresAt
		return nil
	}

	if !slices.Contains(k.secrets, github.Token) {
		k.secrets = append(k.secrets, github.Token)
	}
	replacer := k.supervisor.Masker.Protect(k.secrets)
	k.masking.Store(&replacer)

	if err := k.file.Write(github.Token); err != nil {
		return err
	}
	k.written = github.Token
	k.expiresAt = github.ExpiresAt
	return nil
}
