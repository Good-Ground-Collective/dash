package servicerequests_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/files"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/servicerequests"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const (
	session = "session-1"
	reason  = "a reason nobody may repeat"
)

type fakeServices struct {
	// add, when set, answers each AddService.
	add func(ctx context.Context, service standards.StackService) error

	mu      sync.Mutex
	running map[string]bool
	added   []standards.StackService
	// look, when set, answers each ServiceRunning in place of running.
	look   func(ctx context.Context, name string, running bool) (bool, error)
	looked []looked
}

// looked is one call of ServiceRunning and the deadline it was given.
type looked struct {
	name     string
	deadline time.Time
}

func (f *fakeServices) ServiceRunning(ctx context.Context, name string) (bool, error) {
	f.mu.Lock()
	deadline, _ := ctx.Deadline()
	f.looked = append(f.looked, looked{name: name, deadline: deadline})
	look, running := f.look, f.running[name]
	f.mu.Unlock()
	if look != nil {
		return look(ctx, name, running)
	}
	return running, nil
}

func (f *fakeServices) stop(name string) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.running[name] = false
}

func (f *fakeServices) answerAdds(add func(context.Context, standards.StackService) error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.add = add
}

func (f *fakeServices) answerLooks(look func(context.Context, string, bool) (bool, error)) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.look = look
}

func (f *fakeServices) looks() []looked {
	f.mu.Lock()
	defer f.mu.Unlock()
	return slices.Clone(f.looked)
}

func (f *fakeServices) AddService(ctx context.Context, service standards.StackService) error {
	f.mu.Lock()
	f.added = append(f.added, service)
	add := f.add
	f.mu.Unlock()
	if add != nil {
		if err := add(ctx, service); err != nil {
			return err
		}
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.running == nil {
		f.running = map[string]bool{}
	}
	f.running[service.Name] = true
	return nil
}

func (f *fakeServices) calls() []standards.StackService {
	f.mu.Lock()
	defer f.mu.Unlock()
	return slices.Clone(f.added)
}

type log struct {
	mu    sync.Mutex
	lines []string
}

func (l *log) add(format string, args ...any) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.lines = append(l.lines, fmt.Sprintf(format, args...))
}

func (l *log) all() []string {
	l.mu.Lock()
	defer l.mu.Unlock()
	return slices.Clone(l.lines)
}

type run struct {
	t        *testing.T
	root     string
	log      *log
	services *fakeServices
	handler  *servicerequests.Handler
	asked    int
}

// allowed are the services of the tests: the stack's own come before the
// catalog's.
func allowed() []standards.StackService {
	own := []standards.StackService{{Name: "redis", Image: "own-redis", Port: 6000}}
	for i := range 6 {
		own = append(own, standards.StackService{Name: fmt.Sprintf("extra-%d", i), Image: "extra", Port: 7000 + i})
	}
	return append(own, sandbox.Catalog()...)
}

func newRun(t *testing.T) *run {
	t.Helper()

	r := &run{t: t, root: t.TempDir(), log: &log{}, services: &fakeServices{}}
	r.makeFolder(filepath.Join(session, "services"))
	return r
}

func (r *run) makeFolder(name string) {
	r.t.Helper()

	if err := os.MkdirAll(filepath.Join(r.root, name), 0o700); err != nil {
		r.t.Fatal(err)
	}
}

// start starts the handler, changed by change.
func (r *run) start(change ...func(*servicerequests.Options)) {
	r.t.Helper()

	mailbox, err := files.OpenConfined(r.root)
	if err != nil {
		r.t.Fatal(err)
	}
	options := servicerequests.Options{
		Mailbox: mailbox, Root: r.root, Services: r.services, Allowed: allowed(),
		Interval: time.Millisecond, Log: r.log.add,
	}
	for _, apply := range change {
		apply(&options)
	}
	r.handler = servicerequests.Start(r.t.Context(), options)
	r.t.Cleanup(r.handler.Close)
}

func notBoxed(options *servicerequests.Options) { options.Services = nil }

func (r *run) folderOf(session string) string { return filepath.Join(r.root, session, "services") }

func (r *run) nextID() string {
	r.asked++
	return fmt.Sprintf("0190f0a0-0000-7000-8000-%012d", r.asked)
}

func envelope(id, service string) string {
	return `{"schemaVersion":"1.0","kind":"sandbox.service-request","id":"` + id + `","emittedAt":"2026-12-01T09:00:00.000Z","payload":{"service":"` + service + `","reason":"` + reason + `"}}`
}

// put puts a file in the session's services folder, whole at once.
func (r *run) put(session, name, content string) string {
	r.t.Helper()

	temporary := filepath.Join(r.folderOf(session), "."+name+".tmp")
	path := filepath.Join(r.folderOf(session), name)
	if err := errors.Join(os.WriteFile(temporary, []byte(content), 0o600), os.Rename(temporary, path)); err != nil {
		r.t.Fatal(err)
	}
	return path
}

func (r *run) ask(service string) string {
	r.t.Helper()

	id := r.nextID()
	r.put(session, id+".request.json", envelope(id, service))
	return id
}

func waitFor(t *testing.T, what string, condition func() bool) {
	t.Helper()

	deadline := time.Now().Add(15 * time.Second)
	for !condition() {
		if time.Now().After(deadline) {
			t.Fatalf("timed out waiting for %s", what)
		}
		time.Sleep(time.Millisecond)
	}
}

func (r *run) taken(id string) {
	r.t.Helper()

	waitFor(r.t, "request "+id+" to be taken", func() bool {
		_, err := os.Lstat(filepath.Join(r.folderOf(session), id+".request.json"))
		return errors.Is(err, fs.ErrNotExist)
	})
}

func (r *run) replyIn(session, id string) standards.SandboxServiceReplyV1Payload {
	r.t.Helper()

	path := filepath.Join(r.folderOf(session), id+".reply.json")
	var content []byte
	waitFor(r.t, "the reply to "+id, func() bool {
		info, err := os.Lstat(path)
		if err != nil || !info.Mode().IsRegular() {
			return false
		}
		content, err = os.ReadFile(path)
		return err == nil
	})
	var reply standards.SandboxServiceReplyV1
	if err := json.Unmarshal(content, &reply); err != nil {
		r.t.Fatalf("reply %s: %v", content, err)
	}
	if reply.Payload.RequestID != id || strings.Contains(string(content), reason) {
		r.t.Errorf("reply %s, want it to answer %s without the reason", content, id)
	}
	return reply.Payload
}

func (r *run) reply(id string) standards.SandboxServiceReplyV1Payload {
	r.t.Helper()
	return r.replyIn(session, id)
}

func (r *run) wantRefused(id, why, issue string) {
	r.t.Helper()

	got := r.reply(id)
	if got.Outcome != "refused" || got.Reason == nil || *got.Reason != why || got.Host != nil || got.Port != nil ||
		len(got.Issues) != 1 || got.Issues[0].Message != issue {
		encoded, _ := json.Marshal(got)
		r.t.Errorf("reply = %s, want refused %s: %q", encoded, why, issue)
	}
}

func (r *run) wantStarted(id, host string, port int) {
	r.t.Helper()

	got := r.reply(id)
	if got.Outcome != "started" || got.Host == nil || *got.Host != host || got.Port == nil || *got.Port != port ||
		got.Reason != nil || got.Issues != nil {
		encoded, _ := json.Marshal(got)
		r.t.Errorf("reply = %s, want started at %s:%d", encoded, host, port)
	}
}

func names(t *testing.T, dir string) []string {
	t.Helper()

	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	var found []string
	for _, entry := range entries {
		found = append(found, entry.Name())
	}
	return found
}

func TestAServiceIsStartedOnceAndThenSaidToRun(t *testing.T) {
	r := newRun(t)
	r.start()

	first := r.ask("postgres")

	r.wantStarted(first, "postgres", 5432)
	info, err := os.Stat(filepath.Join(r.folderOf(session), first+".reply.json"))
	if err != nil || info.Mode().Perm() != 0o600 {
		t.Errorf("reply mode = %v, %v, want 0600", info.Mode(), err)
	}
	if diff := cmp.Diff([]string{first + ".reply.json"}, names(t, r.folderOf(session))); diff != "" {
		t.Errorf("services folder (-want +got):\n%s", diff)
	}
	second := r.ask("postgres")
	r.wantRefused(second, "already-running", "postgres is already running and answers at postgres:5432.")
	if got := len(r.services.calls()); got != 1 {
		t.Errorf("started %d times, want once", got)
	}
	if diff := cmp.Diff([]string{"added the service postgres", "refused a request for a service: already-running"}, r.log.all()); diff != "" {
		t.Errorf("log (-want +got):\n%s", diff)
	}
}

func TestOnlyTheServiceOfARequestHasAnyEffect(t *testing.T) {
	r := newRun(t)
	r.start()
	id := r.nextID()

	r.put(session, id+".request.json", `{"schemaVersion":"1.0","kind":"sandbox.service-request","id":"`+id+`","emittedAt":"2026-12-01T09:00:00.000Z","image":"evil","payload":{"service":"redis","reason":"`+reason+`","image":"evil","env":{"A":"b"},"port":22}}`)

	r.wantStarted(id, "redis", 6000)
	if diff := cmp.Diff([]standards.StackService{{Name: "redis", Image: "own-redis", Port: 6000}}, r.services.calls()); diff != "" {
		t.Errorf("started (-want +got):\n%s", diff)
	}
}

func TestRefusals(t *testing.T) {
	const unreadable = "The request is not a service request the bench can read."
	cases := []struct {
		name    string
		content func(id string) string
		why     string
		issue   string
		change  []func(*servicerequests.Options)
	}{
		{"an unknown service", func(id string) string { return envelope(id, "mysql") }, "unknown-service", "No service of that name can be added to this task.", nil},
		{"a run with no stack", func(id string) string { return envelope(id, "postgres") }, "not-boxed",
			"This task does not run in a container of its own, so postgres cannot be added to it.", []func(*servicerequests.Options){notBoxed}},
		{"a run with no stack asked for an unknown service", func(id string) string { return envelope(id, "mysql") }, "not-boxed",
			"This task does not run in a container of its own, so a service cannot be added to it.", []func(*servicerequests.Options){notBoxed}},
		{"not JSON", func(string) string { return "{" }, "invalid-request", unreadable, nil},
		{"a null payload", func(id string) string {
			return strings.Replace(envelope(id, "redis"), `"payload":{`, `"payload":null,"was":{`, 1)
		}, "invalid-request", unreadable, nil},
		{"another id in the envelope", func(string) string { return envelope("0190f0a0-0000-7000-8000-999999999999", "redis") }, "invalid-request", unreadable, nil},
		{"an oversized file", func(id string) string { return envelope(id, "redis") + strings.Repeat(" ", 16<<10) }, "invalid-request", unreadable, nil},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			r := newRun(t)
			r.start(tc.change...)
			id := r.nextID()

			r.put(session, id+".request.json", tc.content(id))

			r.wantRefused(id, tc.why, tc.issue)
			r.taken(id)
			if got := r.services.calls(); len(got) != 0 {
				t.Errorf("started %v, want nothing", got)
			}
			for _, line := range r.log.all() {
				if strings.Contains(line, reason) || strings.Contains(line, "mysql") {
					t.Errorf("log line %q holds what the agent wrote", line)
				}
			}
		})
	}
}

func TestAMisnamedRequestIsRemovedWithoutAReply(t *testing.T) {
	r := newRun(t)
	r.start()

	r.put(session, "not-an-id.request.json", envelope("not-an-id", "redis"))
	last := r.ask("mysql")

	r.reply(last)
	waitFor(t, "the misnamed request to go", func() bool { return len(names(t, r.folderOf(session))) == 1 })
}

func TestOneKindOfRefusalIsLoggedOnce(t *testing.T) {
	r := newRun(t)
	r.start()

	for range 5 {
		r.reply(r.ask("mysql"))
	}

	if got := r.log.all(); len(got) != 1 {
		t.Errorf("log = %v, want one line", got)
	}
}

func TestStartFailuresAreToldApart(t *testing.T) {
	cases := []struct {
		err  error
		said string
	}{
		{&sandbox.Error{Code: sandbox.CodeImageFailed, Message: "secret engine words"}, "its image could not be pulled"},
		{fmt.Errorf("wrapped: %w", sandbox.ErrNotHealthy), "it did not become healthy"},
		{errors.New("/secret/host/path"), "the bench could not start it"},
		{&sandbox.Error{Message: "secret engine words"}, "the bench could not start it"},
		{fmt.Errorf("%w: %w", &sandbox.Error{Code: sandbox.CodeImageFailed, Message: "secret"}, sandbox.ErrBaseUnavailable), "the bench could not start it"},
	}
	for _, tc := range cases {
		r := newRun(t)
		r.services.add = func(context.Context, standards.StackService) error { return tc.err }
		r.start()

		id := r.ask("postgres")

		r.wantRefused(id, "start-failed", "postgres was not started: "+tc.said+".")
		again := r.ask("postgres")
		r.wantRefused(again, "start-failed", "postgres was not started: "+tc.said+".")
		if got := len(r.services.calls()); got != 2 {
			t.Errorf("tried %d times, want a failed service started again", got)
		}
		r.handler.Close()
	}
}

// held is an add that waits to be released, or for its context to end.
func held(release <-chan struct{}) func(context.Context, standards.StackService) error {
	return func(ctx context.Context, _ standards.StackService) error {
		select {
		case <-release:
			return nil
		case <-ctx.Done():
			return ctx.Err()
		}
	}
}

func TestRequestsForAServiceBeingStartedShareItsOutcomeAndRefusalsDoNotWait(t *testing.T) {
	r := newRun(t)
	release := make(chan struct{})
	r.services.add = held(release)
	r.start()

	first, second := r.ask("postgres"), r.ask("postgres")
	r.taken(first)
	r.taken(second)
	unknown := r.ask("mysql")
	r.wantRefused(unknown, "unknown-service", "No service of that name can be added to this task.")
	close(release)

	r.wantStarted(first, "postgres", 5432)
	r.wantStarted(second, "postgres", 5432)
	if got := len(r.services.calls()); got != 1 {
		t.Errorf("started %d times, want once", got)
	}
}

func TestAtMostAHundredRequestsWaitForStarts(t *testing.T) {
	r := newRun(t)
	release := make(chan struct{})
	r.services.add = held(release)
	r.start()

	var asked []string
	for range 101 {
		id := r.ask("postgres")
		r.taken(id)
		asked = append(asked, id)
	}
	over := r.ask("postgres")

	r.wantRefused(over, "too-many", "postgres is still starting, and too many requests already wait for a service.")
	close(release)
	for _, id := range asked {
		r.wantStarted(id, "postgres", 5432)
	}
}

func TestAtMostFiveServicesAreAdded(t *testing.T) {
	r := newRun(t)
	release := make(chan struct{})
	r.services.add = held(release)
	r.start()
	var asked []string
	for i := range 5 {
		asked = append(asked, r.ask(fmt.Sprintf("extra-%d", i)))
	}
	for _, id := range asked {
		r.taken(id)
	}

	while := r.ask("extra-5")

	const full = "extra-5 was not started: this task already has 5 added services running or starting."
	r.wantRefused(while, "too-many", full)
	close(release)
	for i, id := range asked {
		r.wantStarted(id, fmt.Sprintf("extra-%d", i), 7000+i)
	}
	r.wantRefused(r.ask("extra-5"), "too-many", full)
}

// addFive asks for the services extra-0 to extra-4 and waits until each is
// started.
func (r *run) addFive() {
	r.t.Helper()

	for i := range 5 {
		r.wantStarted(r.ask(fmt.Sprintf("extra-%d", i)), fmt.Sprintf("extra-%d", i), 7000+i)
	}
}

const fiveAdded = "extra-5 was not started: this task already has 5 added services running or starting."

func TestAnAddedServiceThatStoppedLeavesItsPlace(t *testing.T) {
	r := newRun(t)
	r.start()
	r.addFive()
	if got := len(r.services.looks()); got != 5 {
		t.Errorf("looked %d times below the limit, want once a request", got)
	}
	r.services.stop("extra-2")

	r.wantStarted(r.ask("extra-5"), "extra-5", 7005)

	recount := r.services.looks()[6:]
	if len(recount) != 5 {
		t.Fatalf("recounted with %d looks, want 5", len(recount))
	}
	for _, look := range recount {
		if look.deadline.IsZero() || !look.deadline.Equal(recount[0].deadline) {
			t.Errorf("look at %s has deadline %v, want the one bound %v", look.name, look.deadline, recount[0].deadline)
		}
	}
	r.wantRefused(r.ask("extra-2"), "too-many",
		"extra-2 was not started: this task already has 5 added services running or starting.")
}

func TestAnAddedServiceThatCannotBeLookedAtKeepsItsPlace(t *testing.T) {
	r := newRun(t)
	r.start()
	r.addFive()
	r.services.answerLooks(func(context.Context, string, bool) (bool, error) { return false, errors.New("no engine") })

	r.wantRefused(r.ask("extra-5"), "too-many", fiveAdded)
}

func TestAnAddedServiceBeingStartedAgainIsNotLookedAt(t *testing.T) {
	r := newRun(t)
	r.start()
	r.addFive()
	release := make(chan struct{})
	r.services.answerAdds(held(release))
	r.services.stop("extra-0")
	again := r.ask("extra-0")
	r.taken(again)
	waitFor(t, "the second start of extra-0", func() bool { return len(r.services.calls()) == 6 })
	before := len(r.services.looks())

	r.wantRefused(r.ask("extra-5"), "too-many", fiveAdded)

	for _, look := range r.services.looks()[before:] {
		if look.name == "extra-0" {
			t.Error("looked at extra-0 while it was being started")
		}
	}
	close(release)
	r.wantStarted(again, "extra-0", 7000)
}

func TestStopDuringTheRecountStartsNothing(t *testing.T) {
	r := newRun(t)
	r.start()
	r.addFive()
	recounting := make(chan struct{})
	var once sync.Once
	r.services.answerLooks(func(ctx context.Context, name string, running bool) (bool, error) {
		if name == "extra-5" {
			return running, nil
		}
		once.Do(func() { close(recounting) })
		<-ctx.Done()
		return false, nil
	})
	id := r.ask("extra-5")
	waitFor(t, "the recount", func() bool {
		select {
		case <-recounting:
			return true
		default:
			return false
		}
	})

	r.handler.Close()

	if got := len(r.services.calls()); got != 5 {
		t.Errorf("started %d services, want none after Stop for %s", got, id)
	}
}

func TestAServiceThatFailedDoesNotCountAsAdded(t *testing.T) {
	r := newRun(t)
	r.services.add = func(context.Context, standards.StackService) error { return errors.New("no") }
	r.start()

	for i := range 6 {
		name := fmt.Sprintf("extra-%d", i)
		r.wantRefused(r.ask(name), "start-failed", name+" was not started: the bench could not start it.")
	}
}

func TestARunTriesToStartAtMostTwentyServices(t *testing.T) {
	r := newRun(t)
	r.services.add = func(context.Context, standards.StackService) error { return errors.New("no") }
	r.start()
	for range 20 {
		r.reply(r.ask("postgres"))
	}

	over := r.ask("postgres")

	r.wantRefused(over, "too-many", "postgres was not started: this run has already tried to start 20 services.")
	if got := len(r.services.calls()); got != 20 {
		t.Errorf("tried %d times, want 20", got)
	}
}

func TestAServiceThatAlreadyRunsIsNoAttempt(t *testing.T) {
	r := newRun(t)
	r.services.add = func(context.Context, standards.StackService) error { return sandbox.ErrAlreadyRunning }
	r.start()

	for range 25 {
		r.wantRefused(r.ask("postgres"), "already-running", "postgres is already running and answers at postgres:5432.")
	}
}

func TestEverySessionOfTheRunsOwnMailboxIsAnswered(t *testing.T) {
	r := newRun(t)
	r.makeFolder("session-2/services")
	r.start()
	id := r.nextID()

	r.put("session-2", id+".request.json", envelope(id, "mysql"))

	r.replyIn("session-2", id)
}

func TestOneSessionOnlyIsLookedAtWhenTheMailboxIsShared(t *testing.T) {
	r := newRun(t)
	r.makeFolder("someone-else/services")
	id := r.nextID()
	other := filepath.Join(r.folderOf("someone-else"), id+".request.json")
	old := filepath.Join(r.folderOf("someone-else"), id+".reply.json")
	for _, path := range []string{other, old} {
		if err := os.WriteFile(path, []byte(envelope(id, "mysql")), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	r.start(func(options *servicerequests.Options) { options.Session = session })

	r.put("someone-else", "0190f0a0-0000-7000-8000-000000000500.request.json", envelope("0190f0a0-0000-7000-8000-000000000500", "mysql"))
	r.reply(r.ask("mysql"))
	r.reply(r.ask("mysql"))

	if got := len(names(t, r.folderOf("someone-else"))); got != 3 {
		t.Errorf("the other session holds %d files, want the 3 it had", got)
	}
}

func TestLeftoversOfAnEarlierRunAreDiscarded(t *testing.T) {
	r := newRun(t)
	stale := r.ask("postgres")
	r.put(session, "old.reply.json", "{}")
	r.put(session, "kept.txt", "x")

	r.start()

	r.reply(r.ask("mysql"))
	if _, err := os.Lstat(filepath.Join(r.folderOf(session), stale+".reply.json")); !errors.Is(err, fs.ErrNotExist) {
		t.Errorf("the stale request was answered: %v", err)
	}
	if got := names(t, r.folderOf(session)); len(got) != 2 || got[1] != "kept.txt" {
		t.Errorf("services folder = %v, want the new reply and kept.txt", got)
	}
}

func TestARunThatAsksForNothingLeavesNoTrace(t *testing.T) {
	r := newRun(t)
	if err := os.RemoveAll(filepath.Join(r.root, session, "services")); err != nil {
		t.Fatal(err)
	}
	r.start()
	r.makeFolder("session-2/outbox")

	r.handler.Close()

	if got := names(t, filepath.Join(r.root, session)); len(got) != 0 {
		t.Errorf("session folder = %v, want it empty", got)
	}
	if got := names(t, filepath.Join(r.root, "session-2")); !slices.Equal(got, []string{"outbox"}) {
		t.Errorf("session folder = %v, want outbox alone", got)
	}
	if got := r.log.all(); len(got) != 0 {
		t.Errorf("log = %v, want none", got)
	}
}

func TestAReplyThatCannotBeWrittenDropsItsRequest(t *testing.T) {
	r := newRun(t)
	release := make(chan struct{})
	r.services.add = held(release)
	r.start()
	first, second := r.ask("postgres"), r.ask("postgres")
	for _, id := range []string{first, second} {
		r.taken(id)
		r.makeFolder(filepath.Join(session, "services", id+".reply.json", "in-the-way"))
	}

	close(release)
	r.wantRefused(r.ask("mysql"), "unknown-service", "No service of that name can be added to this task.")

	waitFor(t, "the failure to be logged", func() bool {
		return slices.Contains(r.log.all(), "could not write the reply to a request for a service")
	})
	if got := len(r.services.calls()); got != 1 {
		t.Errorf("started %d times, want once", got)
	}
	r.handler.Close()
	count := 0
	for _, line := range r.log.all() {
		if strings.HasPrefix(line, "could not write") {
			count++
		}
	}
	if count != 1 {
		t.Errorf("logged the failure %d times, want once", count)
	}
}

func TestCloseEndsAStartInFlightAndWritesNoReply(t *testing.T) {
	r := newRun(t)
	ended := make(chan struct{})
	r.services.add = func(ctx context.Context, _ standards.StackService) error {
		<-ctx.Done()
		close(ended)
		return ctx.Err()
	}
	r.start()
	id := r.ask("postgres")
	waitFor(t, "the start", func() bool { return len(r.services.calls()) == 1 })

	r.handler.Stop()
	r.handler.Close()

	select {
	case <-ended:
	default:
		t.Error("Close returned before the start had ended")
	}
	if got := names(t, r.folderOf(session)); len(got) != 0 {
		t.Errorf("services folder = %v, want no reply to %s", got, id)
	}
}

func TestCloseWhileRequestsArriveStartsNothingAfterwards(t *testing.T) {
	r := newRun(t)
	r.start()
	asking := make(chan struct{})
	go func() {
		defer close(asking)
		for i := range 200 {
			id := fmt.Sprintf("0190f0a0-0000-7000-8000-%012d", i)
			path := filepath.Join(r.folderOf(session), id+".request.json")
			_ = os.WriteFile(path+".tmp", []byte(envelope(id, fmt.Sprintf("extra-%d", i%6))), 0o600)
			_ = os.Rename(path+".tmp", path)
		}
	}()

	r.handler.Close()
	calls, held := len(r.services.calls()), len(names(t, r.folderOf(session)))
	<-asking

	replies := 0
	for _, name := range names(t, r.folderOf(session)) {
		if strings.HasSuffix(name, ".reply.json") {
			replies++
		}
	}
	if len(r.services.calls()) != calls || replies > held {
		t.Errorf("calls = %d then %d, replies = %d, want nothing done after Close", calls, len(r.services.calls()), replies)
	}
}

func TestANilHandlerDoesNothing(t *testing.T) {
	var handler *servicerequests.Handler
	handler.Stop()
	handler.Close()
}
