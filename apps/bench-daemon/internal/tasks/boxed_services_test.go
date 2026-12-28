package tasks_test

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/runstate"
)

const foreignServicesSaid = "leaving the requests for services in a folder that is not of one of the run's sessions"

// requestService leaves a request in the session's services folder as an agent
// does, and answers its path and the one its reply would have.
func requestService(t *testing.T, state runstate.State, session, service string, number int) (request, reply string) {
	t.Helper()

	id := fmt.Sprintf("0190f0a0-0000-7000-8000-%012d", number)
	services := filepath.Join(state.MailboxRoot(), session, "services")
	content := `{"schemaVersion":"1.0","kind":"sandbox.service-request","id":"` + id + `","emittedAt":"2026-12-01T09:00:00.000Z","payload":{"service":"` + service + `","reason":"tests"}}`
	temporary := filepath.Join(services, ".request.tmp")
	request = filepath.Join(services, id+".request.json")
	if err := errors.Join(os.MkdirAll(services, 0o700), os.WriteFile(temporary, []byte(content), 0o600), os.Rename(temporary, request)); err != nil {
		t.Fatal(err)
	}
	return request, filepath.Join(services, id+".reply.json")
}

func isThere(path string) bool {
	_, err := os.Lstat(path)
	return !errors.Is(err, fs.ErrNotExist)
}

func waitForReply(t *testing.T, reply string) {
	t.Helper()
	waitFor(t, "the reply "+filepath.Base(reply), func() bool { return isThere(reply) })
}

func TestSupervisorServesNoFolderOfAnotherSessionToABoxedRun(t *testing.T) {
	b, engine := boxedBench(t, "ask-then-done-when-told")
	taskID := b.boxedTask("boxed")
	b.start()
	state := b.stateRoots(taskID)
	waitForReply(t, filepath.Join(state.MailboxRoot(), "session-1", "services", requestID+".reply.json"))

	request, reply := requestService(t, state, "another", "redis", 2)
	for number := 3; number < 6; number++ {
		_, own := requestService(t, state, "session-1", "postgres", number)
		waitForReply(t, own)
	}

	if !isThere(request) || isThere(reply) {
		t.Errorf("the foreign request is there: %t, its reply: %t; want it left unanswered", isThere(request), isThere(reply))
	}
	if _, created := engine.made(); !slices.Equal(created, []string{"dash-task-" + taskID + ".postgres"}) {
		t.Errorf("created %v, want the run's own service alone", created)
	}
	if got := strings.Count(b.output.String(), foreignServicesSaid); got != 1 {
		t.Errorf("output = %s, want the foreign folder said once, not %d times", b.output.String(), got)
	}
	keep(b.out, "finish", "now")
	b.waitForResult()
}

func TestSupervisorAnswersABoxedRunsEarlyRequestOnceItsSessionIsBound(t *testing.T) {
	b, _ := boxedBench(t, "done-when-released")
	taskID := b.boxedTask("boxed")
	b.start()
	b.file("start-" + taskID + ".json")
	state := b.stateRoots(taskID)

	foreign, foreignReply := requestService(t, state, "another", "redis", 2)
	_, reply := requestService(t, state, "session-1", "postgres", 3)
	if err := b.supervisor.States.Bind(taskID, "session-1"); err != nil {
		t.Fatal(err)
	}

	waitForReply(t, reply)
	if !isThere(foreign) || isThere(foreignReply) {
		t.Errorf("the foreign request is there: %t, its reply: %t; want it left unanswered", isThere(foreign), isThere(foreignReply))
	}
	keep(b.out, releasePrefix+taskID, "")
	b.waitForResult()
}

func TestSupervisorServesEveryFolderOfARunThatIsNotBoxed(t *testing.T) {
	b, _ := boxedBench(t, "done-when-released")
	taskID := b.server.QueueTask("not marked as boxed")
	b.start()
	b.file("start-" + taskID + ".json")

	_, reply := requestService(t, b.stateRoots(taskID), "another", "redis", 2)

	waitForReply(t, reply)
	if strings.Contains(b.output.String(), foreignServicesSaid) {
		t.Errorf("output = %s, want no folder refused", b.output.String())
	}
	keep(b.out, releasePrefix+taskID, "")
	b.waitForResult()
}
