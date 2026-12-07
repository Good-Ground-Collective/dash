package mailbox_test

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dashtest"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/mailbox"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/relaylock"
)

const apiKey = "dash_bench_TEST"

type relayLog struct {
	mu    sync.Mutex
	lines []string
}

func (l *relayLog) write(_ time.Time, format string, args ...any) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.lines = append(l.lines, fmt.Sprintf(format, args...))
}

func (l *relayLog) text() string {
	l.mu.Lock()
	defer l.mu.Unlock()
	return strings.Join(l.lines, "\n")
}

type rig struct {
	root   string
	claim  relaylock.Lock
	server *dashtest.Server
	client *dash.Client
	log    *relayLog
	key    atomic.Pointer[string]
}

func newRig(t *testing.T) *rig {
	t.Helper()
	return newRigWithBodyLimit(t, 0)
}

func newRigWithBodyLimit(t *testing.T, bodyLimit int) *rig {
	t.Helper()

	server := dashtest.New(t, dashtest.Options{APIKey: apiKey, BenchID: "bench-7", OtherAPIKeys: []string{"dash_bench_OTHER"}, MailboxBodyLimit: bodyLimit})
	client, err := dash.New(server.URL, nil)
	if err != nil {
		t.Fatal(err)
	}
	r := &rig{
		root:   filepath.Join(t.TempDir(), "agentic"),
		claim:  relaylock.Lock{PIDPath: filepath.Join(t.TempDir(), "relay.pid")},
		server: server,
		client: client,
		log:    &relayLog{},
	}
	r.useKey(apiKey)
	return r
}

func (r *rig) useKey(key string) { r.key.Store(&key) }

func (r *rig) forwarder() *mailbox.Forwarder {
	return &mailbox.Forwarder{
		Root:  r.root,
		Claim: r.claim,
		Send: func(ctx context.Context, batch []json.RawMessage) ([]dash.MailboxResult, error) {
			return r.client.SendMailbox(ctx, "seth-laptop", *r.key.Load(), batch)
		},
		RelayLog:     r.log.write,
		PollInterval: 2 * time.Millisecond,
		MinBackoff:   time.Millisecond,
		MaxBackoff:   10 * time.Millisecond,
		RejectedPoll: 300 * time.Millisecond,
	}
}

func (r *rig) start(t *testing.T, forwarder *mailbox.Forwarder) (stop func()) {
	t.Helper()

	ctx, cancel := context.WithCancel(t.Context())
	done := make(chan error, 1)
	go func() { done <- forwarder.Run(ctx) }()

	var once bool
	stop = func() {
		if once {
			return
		}
		once = true
		cancel()
		if err := <-done; err != nil {
			t.Errorf("Run() = %v, want nil after it is told to stop", err)
		}
	}
	t.Cleanup(stop)
	return stop
}

func question(id string) string {
	return fmt.Sprintf(`{"schemaVersion":"1.0","kind":"agent.question","id":%q,"emittedAt":"2026-12-04T10:00:00Z","payload":{}}`, id)
}

func (r *rig) outbox(t *testing.T, session string) string {
	t.Helper()
	dir := filepath.Join(r.root, session, "outbox")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	return dir
}

func (r *rig) write(t *testing.T, session, name, content string) string {
	t.Helper()
	dir := r.outbox(t, session)
	path := filepath.Join(dir, name)
	staged := filepath.Join(dir, "."+name+".tmp")
	if err := os.WriteFile(staged, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.Rename(staged, path); err != nil {
		t.Fatal(err)
	}
	return path
}

func (r *rig) writeQuestion(t *testing.T, session, id string) string {
	t.Helper()
	return r.write(t, session, id+".json", question(id))
}

func (r *rig) waitForDeliveries(t *testing.T, count int) {
	t.Helper()
	waitFor(t, fmt.Sprintf("%d envelopes received", count), func() bool { return r.server.MailboxDeliveries() >= count })
}

func fileExists(file string) bool {
	_, err := os.Stat(file)
	return err == nil
}

func waitFor(t *testing.T, what string, condition func() bool) {
	t.Helper()
	deadline := time.Now().Add(15 * time.Second)
	for !condition() {
		if time.Now().After(deadline) {
			t.Fatalf("timed out waiting for %s", what)
		}
		time.Sleep(2 * time.Millisecond)
	}
}

func startSleeper(t *testing.T) *exec.Cmd {
	t.Helper()
	command := exec.CommandContext(t.Context(), "sleep", "60")
	if err := command.Start(); err != nil {
		t.Fatalf("start a stand-in for another sender: %v", err)
	}
	t.Cleanup(func() { _ = command.Process.Kill(); _ = command.Wait() })
	return command
}

func TestForwarderSendsInSessionThenFileOrderAndDeletesCreatedFiles(t *testing.T) {
	r := newRig(t)
	paths := []string{
		r.writeQuestion(t, "s2", "b-1"),
		r.writeQuestion(t, "s1", "z-1"),
		r.writeQuestion(t, "s1", "a-1"),
	}
	r.start(t, r.forwarder())

	waitFor(t, "every file to be deleted", func() bool {
		return !slices.ContainsFunc(paths, fileExists)
	})

	want := []string{"a-1", "z-1", "b-1"}
	if diff := cmp.Diff(want, r.server.MailboxQuestions()); diff != "" {
		t.Errorf("stored questions in order (-want +got):\n%s", diff)
	}
	if diff := cmp.Diff([]string{"seth-laptop"}, r.server.MailboxReporters()); diff != "" {
		t.Errorf("reporters (-want +got):\n%s", diff)
	}
}

func TestForwarderDeletesAFileDashAnsweredDuplicate(t *testing.T) {
	r := newRig(t)
	stop := r.start(t, r.forwarder())
	first := r.writeQuestion(t, "s1", "q-1")
	waitFor(t, "the first file to be deleted", func() bool { return !fileExists(first) })

	again := r.writeQuestion(t, "s1", "q-1")
	waitFor(t, "the repeated file to be deleted", func() bool { return !fileExists(again) })
	stop()

	if got := r.server.MailboxDeliveries(); got != 2 {
		t.Errorf("Dash received %d envelopes, want the same one twice", got)
	}
	if got := len(r.server.MailboxQuestions()); got != 1 {
		t.Errorf("Dash stored %d questions, want 1", got)
	}
}

func TestForwarderDeletesInvalidFilesAndLogsWhy(t *testing.T) {
	tests := []struct {
		name    string
		content string
		reason  string
	}{
		{"malformed", `{"id":"q-1"}`, "malformed"},
		{"unknown kind", `{"kind":"agent.other","id":"q-1"}`, "unknown-kind"},
		{"not yet supported", `{"kind":"agent.answer","id":"q-1"}`, "not-yet-supported"},
		{"id in use", question("q-1"), "id-in-use"},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			r := newRig(t)
			r.server.ClaimMailboxID("dash_bench_OTHER", "q-1")
			path := r.write(t, "s1", "q-1.json", test.content)
			r.start(t, r.forwarder())

			waitFor(t, "the refused file to be deleted", func() bool { return !fileExists(path) })

			if got := r.log.text(); !strings.Contains(got, test.reason) || !strings.Contains(got, path) {
				t.Errorf("relay log = %q, want it to name %s and %q", got, path, test.reason)
			}
			if got := len(r.server.MailboxQuestions()); got != 0 {
				t.Errorf("Dash stored %d questions for a refused envelope, want 0", got)
			}
		})
	}
}

func TestForwarderLogsTheIssuesOfAnInvalidEnvelope(t *testing.T) {
	r := newRig(t)
	path := r.write(t, "s1", "q-1.json", `{"kind":"agent.question"}`)
	r.start(t, r.forwarder())

	waitFor(t, "the refused file to be deleted", func() bool { return !fileExists(path) })

	if got := r.log.text(); !strings.Contains(got, "id required") {
		t.Errorf("relay log = %q, want it to carry the issue path and message", got)
	}
}

func TestForwarderSendsAtMostOneHundredEnvelopesToARequest(t *testing.T) {
	r := newRig(t)
	for i := range 250 {
		r.writeQuestion(t, "s1", fmt.Sprintf("q-%03d", i))
	}
	r.start(t, r.forwarder())

	waitFor(t, "250 questions stored", func() bool { return len(r.server.MailboxQuestions()) == 250 })

	if diff := cmp.Diff([]int{100, 100, 50}, r.server.MailboxBatches()); diff != "" {
		t.Errorf("batch sizes (-want +got):\n%s", diff)
	}
}

func TestForwarderIgnoresDotFilesAndFilesNotEndingInJSON(t *testing.T) {
	r := newRig(t)
	r.write(t, "s1", ".q-0.json", question("q-0"))
	r.write(t, "s1", "notes.txt", "hello")
	r.write(t, "s1", "q-2.json.tmp", question("q-2"))
	sent := r.writeQuestion(t, "s1", "q-1")
	if err := os.WriteFile(filepath.Join(r.root, "stray-file"), nil, 0o644); err != nil {
		t.Fatal(err)
	}
	r.start(t, r.forwarder())

	waitFor(t, "the complete file to be deleted", func() bool { return !fileExists(sent) })
	time.Sleep(30 * time.Millisecond)

	if diff := cmp.Diff([]string{"q-1"}, r.server.MailboxQuestions()); diff != "" {
		t.Errorf("stored questions (-want +got):\n%s", diff)
	}
	for _, name := range []string{".q-0.json", "notes.txt", "q-2.json.tmp"} {
		if !fileExists(filepath.Join(r.root, "s1", "outbox", name)) {
			t.Errorf("%s was removed, want it left alone", name)
		}
	}
}

func TestForwarderKeepsFilesWhileDashIsDownAndSendsThemWhenItIsBack(t *testing.T) {
	r := newRig(t)
	r.server.SetMailboxOutage(true)
	path := r.writeQuestion(t, "s1", "q-1")
	r.start(t, r.forwarder())

	time.Sleep(60 * time.Millisecond)
	if !fileExists(path) {
		t.Fatal("the file was deleted while Dash answered 503, want it kept")
	}

	r.server.SetMailboxOutage(false)
	waitFor(t, "the file to be deleted once Dash is back", func() bool { return !fileExists(path) })

	if diff := cmp.Diff([]string{"q-1"}, r.server.MailboxQuestions()); diff != "" {
		t.Errorf("stored questions (-want +got):\n%s", diff)
	}
}

func TestForwarderKeepsFilesWhenDashAnswersAnUnreadableBody(t *testing.T) {
	r := newRig(t)
	path := r.writeQuestion(t, "s1", "q-1")
	forwarder := r.forwarder()
	var attempts atomic.Int32
	forwarder.Send = func(context.Context, []json.RawMessage) ([]dash.MailboxResult, error) {
		attempts.Add(1)
		return nil, dash.ErrUnreadableAnswer
	}
	r.start(t, forwarder)

	waitFor(t, "a second attempt", func() bool { return attempts.Load() >= 2 })
	if !fileExists(path) {
		t.Error("the file was deleted although Dash gave no result for it, want it kept")
	}
}

func TestForwarderAsksAgainOnlyEveryRejectedPollAfterDashRefusesTheKey(t *testing.T) {
	r := newRig(t)
	r.useKey("dash_bench_REVOKED")
	path := r.writeQuestion(t, "s1", "q-1")
	r.start(t, r.forwarder())

	waitFor(t, "the first refusal", func() bool { return r.server.MailboxKeyRefusals() >= 1 })
	time.Sleep(100 * time.Millisecond)
	if got := r.server.MailboxKeyRefusals(); got != 1 {
		t.Errorf("Dash refused the key %d times within 100 ms, want it asked once and then left for the 300 ms poll", got)
	}
	if !fileExists(path) {
		t.Fatal("the file was deleted although Dash refused the key, want it kept")
	}

	waitFor(t, "the second ask", func() bool { return r.server.MailboxKeyRefusals() >= 2 })
	r.useKey(apiKey)
	waitFor(t, "the file to be deleted once the key is accepted", func() bool { return !fileExists(path) })
}

func TestForwarderSetsAsideFilesItCannotParseAndGoesOn(t *testing.T) {
	r := newRig(t)
	notJSON := r.write(t, "s1", "q-1.json", "{not json")
	directory := filepath.Join(r.outbox(t, "s1"), "q-2.json")
	if err := os.Mkdir(directory, 0o755); err != nil {
		t.Fatal(err)
	}
	good := r.writeQuestion(t, "s1", "q-3")
	r.start(t, r.forwarder())

	waitFor(t, "the good file to be deleted", func() bool { return !fileExists(good) })

	for _, aside := range []string{
		filepath.Join(filepath.Dir(notJSON), ".q-1.json.bad"),
		filepath.Join(filepath.Dir(notJSON), ".q-2.json.bad"),
	} {
		if !fileExists(aside) {
			t.Errorf("%s is missing, want the unparsable file moved there", aside)
		}
	}
	if fileExists(notJSON) || fileExists(directory) {
		t.Error("an unparsable file is still listed as an envelope")
	}
	if diff := cmp.Diff([]string{"q-3"}, r.server.MailboxQuestions()); diff != "" {
		t.Errorf("stored questions (-want +got):\n%s", diff)
	}
	if got := r.log.text(); !strings.Contains(got, ".q-1.json.bad") {
		t.Errorf("relay log = %q, want the move logged", got)
	}
}

func TestForwarderLogsOnceAndIgnoresAFileItCannotSetAside(t *testing.T) {
	if os.Geteuid() == 0 {
		t.Skip("a read-only folder does not stop root")
	}
	r := newRig(t)
	bad := r.write(t, "s1", "q-1.json", "{not json")
	outbox := filepath.Dir(bad)
	if err := os.Chmod(outbox, 0o555); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.Chmod(outbox, 0o755) })
	r.start(t, r.forwarder())

	waitFor(t, "the failed move to be logged", func() bool { return strings.Contains(r.log.text(), "could not set aside") })
	time.Sleep(60 * time.Millisecond)

	if got := strings.Count(r.log.text(), "could not set aside"); got != 1 {
		t.Errorf("the failed move was logged %d times, want once", got)
	}
}

func TestForwarderSendsNothingWhileAnotherLiveProcessHoldsTheClaim(t *testing.T) {
	r := newRig(t)
	other := startSleeper(t)
	if err := os.WriteFile(r.claim.PIDPath, []byte(strconv.Itoa(other.Process.Pid)), 0o644); err != nil {
		t.Fatal(err)
	}
	path := r.writeQuestion(t, "s1", "q-1")
	r.start(t, r.forwarder())

	time.Sleep(100 * time.Millisecond)
	if got := r.server.MailboxDeliveries(); got != 0 {
		t.Fatalf("Dash received %d envelopes while another live process held the claim, want 0", got)
	}

	if err := other.Process.Kill(); err != nil {
		t.Fatal(err)
	}
	_ = other.Wait()
	waitFor(t, "the file to be deleted once the claim is free", func() bool { return !fileExists(path) })
}

func TestForwarderHoldsTheClaimWhileRunningAndGivesItUpWhenStopped(t *testing.T) {
	r := newRig(t)
	stop := r.start(t, r.forwarder())

	waitFor(t, "the claim to be held", r.claim.Held)
	stop()

	if r.claim.Held() {
		t.Error("the claim is still held after the Forwarder stopped, want it released")
	}
}

func TestForwarderWaitsAfterEachFailureInsteadOfRetryingEveryPoll(t *testing.T) {
	r := newRig(t)
	r.writeQuestion(t, "s1", "q-1")
	forwarder := r.forwarder()
	forwarder.MinBackoff = 40 * time.Millisecond
	forwarder.MaxBackoff = 40 * time.Millisecond
	var attempts atomic.Int32
	forwarder.Send = func(context.Context, []json.RawMessage) ([]dash.MailboxResult, error) {
		attempts.Add(1)
		return nil, dash.ErrUnreadableAnswer
	}
	r.start(t, forwarder)

	time.Sleep(100 * time.Millisecond)

	if got := attempts.Load(); got < 1 || got > 5 {
		t.Errorf("%d attempts in 100 ms with a 40 ms backoff, want between 1 and 5, not one per 2 ms poll", got)
	}
}

func TestForwarderSetsAsideAnOversizedEnvelopeAndDeliversTheOnesBatchedWithIt(t *testing.T) {
	r := newRigWithBodyLimit(t, 2000)
	small := []string{
		r.writeQuestion(t, "s1", "a-1"),
		r.writeQuestion(t, "s1", "c-1"),
	}
	oversized := r.write(t, "s1", "b-1.json", strings.Replace(question("b-1"), `"payload":{}`, `"payload":{"text":"`+strings.Repeat("x", 5000)+`"}`, 1))
	r.start(t, r.forwarder())

	aside := filepath.Join(filepath.Dir(oversized), ".b-1.json.bad")
	waitFor(t, "the small files to be delivered and the large one set aside", func() bool {
		return !slices.ContainsFunc(small, fileExists) && fileExists(aside)
	})

	if fileExists(oversized) {
		t.Errorf("the oversized envelope %s is still in the outbox", oversized)
	}
	if diff := cmp.Diff([]string{"a-1", "c-1"}, r.server.MailboxQuestions()); diff != "" {
		t.Errorf("stored questions (-want +got):\n%s", diff)
	}
	if got := r.log.text(); !strings.Contains(got, "set aside the mailbox file "+oversized) {
		t.Errorf("relay log = %q, want it to say the oversized file was set aside", got)
	}
	if r.server.MailboxTooLarge() == 0 {
		t.Error("Dash never answered 413, so the test did not exercise the oversized path")
	}
}
