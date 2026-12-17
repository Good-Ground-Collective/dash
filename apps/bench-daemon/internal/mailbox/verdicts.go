package mailbox

import (
	"fmt"
	"regexp"
	"slices"
	"strings"
	"time"
)

var verdictKeyPattern = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\.v[1-9][0-9]*$`)

// VerdictKey names one version of an artifact the way the shared state file
// and the artifact's status file do: <artifactId>.v<version>.
func VerdictKey(artifactID string, version int) string {
	return fmt.Sprintf("%s.v%d", artifactID, version)
}

// verdictKeyOfStatusFile is the verdict key of an inbox file name that holds an
// artifact's status, and false for any other file name.
func verdictKeyOfStatusFile(fileName string) (string, bool) {
	key, isStatus := strings.CutSuffix(fileName, ".status.json")
	return key, isStatus && validVerdictKey(key)
}

func validVerdictKey(key string) bool { return verdictKeyPattern.MatchString(key) }

// AwaitVerdict notes that Dash took the artifact version named by key and its
// verdict has not arrived, so the Poller asks at the busy pace for up to
// verdictLifetime. It ignores a key whose verdict was handled in this process,
// as the Poller may fetch a verdict before the Forwarder has recorded the
// delivery, and one that is already awaited keeps its first time.
func (q *OpenQuestions) AwaitVerdict(key string) {
	if q == nil {
		return
	}
	q.mu.Lock()
	defer q.mu.Unlock()

	if slices.Contains(q.settled, key) {
		return
	}
	wasEmpty := q.emptyLocked()
	if _, awaited := q.awaitingSince[key]; !awaited {
		if q.awaitingSince == nil {
			q.awaitingSince = map[string]time.Time{}
		}
		q.awaitingSince[key] = q.now()
		q.unsaved = true
	}
	q.wakeLocked(wasEmpty)
}

// VerdictArrived ends the wait for the artifact version named by key because
// its verdict was handled: written, or not writable because its session is
// gone. The key is remembered, so a late delivery of the artifact does not
// await a verdict that was already dealt with.
func (q *OpenQuestions) VerdictArrived(key string) {
	if q == nil {
		return
	}
	q.mu.Lock()
	defer q.mu.Unlock()

	q.rememberSettledLocked(key)
	if _, awaited := q.awaitingSince[key]; awaited {
		delete(q.awaitingSince, key)
		q.unsaved = true
	}
}

// ArtifactRefused ends the wait for the artifact version named by key because
// Dash refused it. The key is not remembered: the publisher may correct the
// artifact and publish the same version again, and Dash, which stored nothing,
// takes it and then sends a verdict to wait for.
func (q *OpenQuestions) ArtifactRefused(key string) {
	if q == nil {
		return
	}
	q.mu.Lock()
	defer q.mu.Unlock()

	if _, awaited := q.awaitingSince[key]; awaited {
		delete(q.awaitingSince, key)
		q.unsaved = true
	}
}

func (q *OpenQuestions) expireVerdictsLocked() {
	expiredBefore := q.now().Add(-verdictLifetime)
	for key, since := range q.awaitingSince {
		if since.Before(expiredBefore) {
			delete(q.awaitingSince, key)
			q.unsaved = true
		}
	}
}
