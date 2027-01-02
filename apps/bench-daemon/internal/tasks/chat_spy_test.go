package tasks_test

import (
	"context"
	"errors"
	"slices"
	"sync"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
)

// chatSpy counts the chat calls the Supervisor makes, and fails or holds some
// of them on request. The zero value passes every call through.
type chatSpy struct {
	mu sync.Mutex

	transcriptFailures int
	ackFailures        int
	holdDeltas         bool
	transcriptDown     bool
	fetchDown          bool

	fetchedAt        []time.Time
	takes            []dash.MessageTake
	transcriptCalls  int
	ackCalls         int
	deltaCalls       int
	downloadedImages []string

	// optionsErrors are answered to the next reports of session options, one
	// each, and optionsDown fails every one. heldOptions, when set, holds the
	// next report until it is closed.
	optionsErrors []error
	optionsDown   bool
	heldOptions   chan struct{}
	options       []dash.SessionOptions
}

func (l *spyLink) FetchChatMessages(ctx context.Context, taskID, claimID string, take dash.MessageTake) (dash.ChatMessages, error) {
	l.chat.mu.Lock()
	l.chat.fetchedAt = append(l.chat.fetchedAt, time.Now())
	l.chat.takes = append(l.chat.takes, take)
	fail := l.chat.fetchDown
	l.chat.mu.Unlock()

	if fail {
		return dash.ChatMessages{}, errors.New("the link to Dash is out of reach")
	}
	return l.Link.FetchChatMessages(ctx, taskID, claimID, take)
}

func (l *spyLink) AckChatMessages(ctx context.Context, taskID, claimID string, messageIDs []string) error {
	l.chat.mu.Lock()
	l.chat.ackCalls++
	fail := l.chat.ackFailures > 0
	if fail {
		l.chat.ackFailures--
	}
	l.chat.mu.Unlock()

	if fail {
		return errors.New("the link to Dash is out of reach")
	}
	return l.Link.AckChatMessages(ctx, taskID, claimID, messageIDs)
}

func (l *spyLink) ReportTranscript(ctx context.Context, taskID, claimID string, entries []dash.TranscriptEntry) error {
	l.chat.mu.Lock()
	l.chat.transcriptCalls++
	fail := l.chat.transcriptDown || l.chat.transcriptFailures > 0
	if fail && !l.chat.transcriptDown {
		l.chat.transcriptFailures--
	}
	l.chat.mu.Unlock()

	if fail {
		return errors.New("the link to Dash is out of reach")
	}
	return l.Link.ReportTranscript(ctx, taskID, claimID, entries)
}

func (l *spyLink) ReportDeltas(ctx context.Context, taskID, claimID, text string) error {
	l.chat.mu.Lock()
	l.chat.deltaCalls++
	hold := l.chat.holdDeltas
	l.chat.mu.Unlock()

	if hold {
		<-ctx.Done()
		return ctx.Err()
	}
	return l.Link.ReportDeltas(ctx, taskID, claimID, text)
}

func (l *spyLink) ReportSessionOptions(ctx context.Context, taskID, claimID string, options dash.SessionOptions) error {
	l.chat.mu.Lock()
	l.chat.options = append(l.chat.options, options)
	held := l.chat.heldOptions
	l.chat.heldOptions = nil
	var fail error
	if len(l.chat.optionsErrors) > 0 {
		fail, l.chat.optionsErrors = l.chat.optionsErrors[0], l.chat.optionsErrors[1:]
	}
	if l.chat.optionsDown {
		fail = errors.New("the link to Dash is out of reach")
	}
	l.chat.mu.Unlock()

	if held != nil {
		<-held
	}
	if fail != nil {
		return fail
	}
	return l.Link.ReportSessionOptions(ctx, taskID, claimID, options)
}

// optionsAttempts are the reports of session options the Supervisor sent,
// whether or not Dash got them.
func (l *spyLink) optionsAttempts() []dash.SessionOptions {
	l.chat.mu.Lock()
	defer l.chat.mu.Unlock()
	return slices.Clone(l.chat.options)
}

func (l *spyLink) setOptionsDown(down bool) {
	l.chat.mu.Lock()
	defer l.chat.mu.Unlock()
	l.chat.optionsDown = down
}

func (l *spyLink) FetchTaskImage(ctx context.Context, taskID, claimID, sha256 string) (dash.TaskImage, error) {
	l.chat.mu.Lock()
	l.chat.downloadedImages = append(l.chat.downloadedImages, sha256)
	l.chat.mu.Unlock()
	return l.Link.FetchTaskImage(ctx, taskID, claimID, sha256)
}

func (l *spyLink) fetchTimes() []time.Time {
	l.chat.mu.Lock()
	defer l.chat.mu.Unlock()
	return slices.Clone(l.chat.fetchedAt)
}

func (l *spyLink) fetchTakes() []dash.MessageTake {
	l.chat.mu.Lock()
	defer l.chat.mu.Unlock()
	return slices.Clone(l.chat.takes)
}

func (l *spyLink) acks() int {
	l.chat.mu.Lock()
	defer l.chat.mu.Unlock()
	return l.chat.ackCalls
}

func (l *spyLink) transcriptAttempts() int {
	l.chat.mu.Lock()
	defer l.chat.mu.Unlock()
	return l.chat.transcriptCalls
}

func (l *spyLink) deltaAttempts() int {
	l.chat.mu.Lock()
	defer l.chat.mu.Unlock()
	return l.chat.deltaCalls
}

func (l *spyLink) setTranscript(down bool, failures int) {
	l.chat.mu.Lock()
	defer l.chat.mu.Unlock()
	l.chat.transcriptDown = down
	l.chat.transcriptFailures = failures
}

func (l *spyLink) setFetchDown() {
	l.chat.mu.Lock()
	defer l.chat.mu.Unlock()
	l.chat.fetchDown = true
}

func (l *spyLink) imageDownloads(sha256 string) int {
	l.chat.mu.Lock()
	defer l.chat.mu.Unlock()
	return len(slices.DeleteFunc(slices.Clone(l.chat.downloadedImages), func(id string) bool { return id != sha256 }))
}
