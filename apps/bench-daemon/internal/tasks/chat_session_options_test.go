package tasks_test

import (
	"bufio"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/atomicfile"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const (
	// scripted is the runner behaviour that prints the lines the test gives it.
	scripted         = "scripted"
	scriptStepPrefix = "step-"

	doneLine = `{"type":"result","outcome":"done","sessionId":"session-1","answer":"ok","errors":[],"durationMs":10}`
)

func stepFile(taskID string, step int) string {
	return fmt.Sprintf("%s%s-%d", scriptStepPrefix, taskID, step)
}

// runScripted prints each step the test writes, in order, and ends after a step
// that holds a result, or when its input closes.
func runScripted(stdin *bufio.Reader, out, taskID string) int {
	go func() {
		_, _ = io.Copy(io.Discard, stdin)
		os.Exit(2)
	}()

	for step := 1; ; {
		content, err := os.ReadFile(filepath.Join(out, stepFile(taskID, step)))
		if err != nil {
			time.Sleep(5 * time.Millisecond)
			continue
		}
		line(string(content))
		if strings.Contains(string(content), `"type":"result"`) {
			return 0
		}
		step++
	}
}

// script is a running chat whose runner prints what the test says.
type script struct {
	t     *testing.T
	b     *bench
	chat  string
	steps int
	texts int
}

func startScript(t *testing.T, b *bench) *script {
	t.Helper()
	return &script{t: t, b: b, chat: startedChat(t, b, "Hello?")}
}

func (s *script) prints(lines ...string) {
	s.t.Helper()

	s.steps++
	path := filepath.Join(s.b.out, stepFile(s.chat, s.steps))
	if err := atomicfile.Write(path, []byte(strings.Join(lines, "\n")), 0o600); err != nil {
		s.t.Fatal(err)
	}
}

// printsAndIsRead prints the lines and waits until the daemon has read them all,
// which a line of text after them reaching the transcript shows.
func (s *script) printsAndIsRead(lines ...string) {
	s.t.Helper()

	s.texts++
	s.prints(append(lines, `{"type":"text","text":"read"}`)...)
	waitForTranscript(s.t, s.b, s.chat, s.texts)
}

// ends finishes the chat and waits for its result, by which time the relay has
// sent all it is going to.
func (s *script) ends() {
	s.t.Helper()

	s.prints(doneLine)
	if got := s.b.waitForResult().Payload; got.Outcome != standards.TaskResultV1PayloadOutcomeDone {
		s.t.Fatalf("result = %q %+v, want done", got.Outcome, got.Failure)
	}
}

func (s *script) reports() []dash.SessionOptions { return s.b.server.ChatSessionOptions(s.chat) }

func (s *script) waitForReports(count int) {
	s.t.Helper()
	waitFor(s.t, fmt.Sprintf("%d reports of session options", count), func() bool { return len(s.reports()) >= count })
}

func (s *script) waitForAttempts(count int) {
	s.t.Helper()
	waitFor(s.t, fmt.Sprintf("%d attempts to report session options", count), func() bool { return len(s.b.link.optionsAttempts()) >= count })
}

func sessionNaming(model string) string {
	return fmt.Sprintf(`{"type":"session","sessionId":"session-1","model":%q,"pluginErrors":[]}`, model)
}

// listing is a session.options line with one command of the name.
func listing(command string) string {
	return fmt.Sprintf(`{"type":"session.options","models":[{"id":"sonnet","name":"Sonnet","resolvedModel":"claude-sonnet","effortLevels":["low"]}],`+
		`"commands":[{"name":%q,"description":"Greets","argumentHint":"<name>","aliases":["hi"]}]}`, command)
}

// listed is the report of listing(command) with the model in use, "" for none
// known.
func listed(command, model string) dash.SessionOptions {
	options := dash.SessionOptions{
		Models:   []dash.SessionModel{{ID: "sonnet", Name: "Sonnet", ResolvedModel: "claude-sonnet", EffortLevels: []string{"low"}}},
		Commands: []dash.SessionCommand{{Name: command, Description: "Greets", ArgumentHint: "<name>", Aliases: []string{"hi"}}},
	}
	if model != "" {
		options.CurrentModel = &model
	}
	return options
}

func wantReports(t *testing.T, got []dash.SessionOptions, want ...dash.SessionOptions) {
	t.Helper()
	if diff := cmp.Diff(want, got); diff != "" {
		t.Errorf("reports of session options (-want +got):\n%s", diff)
	}
}

func TestSupervisorReportsAChatsSessionOptionsAsTheyChange(t *testing.T) {
	b := newBench(t, scripted)
	s := startScript(t, b)

	s.prints(sessionNaming("m1"), listing("greet"))
	s.waitForReports(1)
	s.prints(listing("wave"))
	s.waitForReports(2)
	s.prints(sessionNaming("m2"))
	s.waitForReports(3)
	s.ends()

	wantReports(t, s.reports(), listed("greet", "m1"), listed("wave", "m1"), listed("wave", "m2"))
}

func TestSupervisorReportsNothingNewForASessionLineWithNoNewModel(t *testing.T) {
	b := newBench(t, scripted)
	s := startScript(t, b)
	s.prints(sessionNaming("m1"), listing("greet"))
	s.waitForReports(1)

	s.prints(sessionNaming("m1"), sessionNaming(""))
	s.ends()

	wantReports(t, s.reports(), listed("greet", "m1"))
}

func TestSupervisorReportsAModelNamedAfterTheLists(t *testing.T) {
	b := newBench(t, scripted)
	s := startScript(t, b)

	s.prints(listing("greet"))
	s.waitForReports(1)
	s.prints(sessionNaming("m1"))
	s.waitForReports(2)
	s.ends()

	wantReports(t, s.reports(), listed("greet", ""), listed("greet", "m1"))
}

func TestSupervisorReportsNoSessionOptionsBeforeTheLists(t *testing.T) {
	b := newBench(t, scripted)
	s := startScript(t, b)

	s.prints(sessionNaming("m1"))
	s.ends()

	if got := b.link.optionsAttempts(); len(got) != 0 {
		t.Errorf("reports sent = %+v, want none", got)
	}
}

func TestSupervisorReportsSessionOptionsWithEmptyListsAndNoNullForMissingFields(t *testing.T) {
	b := newBench(t, scripted)
	s := startScript(t, b)

	s.prints(`{"type":"session.options","models":[],"commands":[]}`)
	s.waitForReports(1)
	s.prints(`{"type":"session.options","models":[{"id":"opus","name":"Opus"}],"commands":[{"name":"bare"}]}`)
	s.waitForReports(2)
	s.ends()

	wantReports(t, s.reports(),
		dash.SessionOptions{Models: []dash.SessionModel{}, Commands: []dash.SessionCommand{}},
		dash.SessionOptions{
			Models:   []dash.SessionModel{{ID: "opus", Name: "Opus", EffortLevels: []string{}}},
			Commands: []dash.SessionCommand{{Name: "bare", Aliases: []string{}}},
		})
}

func TestSupervisorSendsOnlyTheNewestSessionOptionsAfterAnOutage(t *testing.T) {
	b := newBench(t, scripted)
	b.link.setOptionsDown(true)
	s := startScript(t, b)
	s.prints(sessionNaming("m1"), listing("first"))
	s.waitForAttempts(1)

	s.printsAndIsRead(listing("second"), listing("third"))
	b.link.setOptionsDown(false)
	s.ends()

	wantReports(t, s.reports(), listed("third", "m1"))
}

func TestSupervisorNeverSendsSessionOptionsReplacedWhileASendWasInFlight(t *testing.T) {
	cases := []struct {
		name  string
		first []error
	}{
		{"the send succeeds", nil},
		{"the send fails", []error{errors.New("the link to Dash is out of reach")}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			b := newBench(t, scripted)
			held := make(chan struct{})
			b.link.chat.heldOptions = held
			b.link.chat.optionsErrors = tc.first
			s := startScript(t, b)
			s.prints(sessionNaming("m1"), listing("first"))
			s.waitForAttempts(1)

			s.printsAndIsRead(listing("second"), listing("third"))
			close(held)
			s.ends()

			wantReports(t, b.link.optionsAttempts(), listed("first", "m1"), listed("third", "m1"))
		})
	}
}

func TestSupervisorSendsSessionOptionsAgainAfterAFailureThatMayPass(t *testing.T) {
	cases := []struct {
		name    string
		failure error
	}{
		{"Dash out of reach", errors.New("the link to Dash is out of reach")},
		{"server error", &dash.StatusError{Status: http.StatusInternalServerError}},
		{"request timeout", &dash.StatusError{Status: http.StatusRequestTimeout}},
		{"too early", &dash.StatusError{Status: http.StatusTooEarly}},
		{"too many requests", &dash.StatusError{Status: http.StatusTooManyRequests}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			b := newBench(t, scripted)
			b.link.chat.optionsErrors = []error{tc.failure, tc.failure}
			s := startScript(t, b)

			s.prints(listing("greet"))
			s.waitForReports(1)
			s.ends()

			wantReports(t, s.reports(), listed("greet", ""))
			if got := len(b.link.optionsAttempts()); got != 3 {
				t.Errorf("attempts = %d, want 2 failures and a success", got)
			}
		})
	}
}

func TestSupervisorDropsRefusedSessionOptionsAndSendsTheNextChange(t *testing.T) {
	cases := []struct {
		name    string
		refusal error
	}{
		{"bad request", &dash.StatusError{Status: http.StatusBadRequest}},
		{"too large", &dash.StatusError{Status: http.StatusRequestEntityTooLarge}},
		{"not a chat", &dash.StatusError{Status: http.StatusConflict, Code: "TASK_NOT_CHAT"}},
		{"key rejected", dash.ErrKeyRejected},
		{"tasks not permitted", dash.ErrTasksNotPermitted},
		{"credentials revoked", dash.ErrCredentialsRevoked},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			b := newBench(t, scripted)
			b.link.chat.optionsErrors = []error{tc.refusal}
			s := startScript(t, b)
			s.prints(listing("refused"))
			s.waitForAttempts(1)

			s.printsAndIsRead()
			s.prints(listing("next"))
			s.waitForReports(1)
			s.ends()

			wantReports(t, b.link.optionsAttempts(), listed("refused", ""), listed("next", ""))
		})
	}
}

func TestSupervisorStopsReportingSessionOptionsToADashWithoutTheRoute(t *testing.T) {
	b := newBench(t, scripted)
	b.server.LackSessionOptions(true)
	s := startScript(t, b)
	s.prints(listing("greet"))
	s.waitForAttempts(1)
	waitFor(t, "the missing route to be logged", func() bool { return strings.Contains(b.output.String(), "takes no session options") })

	s.printsAndIsRead(listing("wave"), sessionNaming("m1"))
	s.ends()

	if got := len(b.link.optionsAttempts()); got != 1 {
		t.Errorf("attempts = %d, want 1", got)
	}
	if got := strings.Count(b.output.String(), "takes no session options"); got != 1 {
		t.Errorf("log lines about the missing route = %d, want 1", got)
	}
}

func TestSupervisorStopsTheRelayWhenReportingSessionOptionsSaysTheClaimIsLost(t *testing.T) {
	b := newBench(t, scripted)
	b.link.chat.optionsErrors = []error{dash.ErrTaskLeaseLost}
	s := startScript(t, b)
	s.prints(listing("greet"))
	waitFor(t, "the lost claim to be logged", func() bool { return strings.Contains(b.output.String(), "no longer holds this claim") })

	s.prints(listing("wave"), `{"type":"text","text":"unheard"}`)
	s.ends()

	if got := len(b.link.optionsAttempts()); got != 1 {
		t.Errorf("attempts = %d, want 1", got)
	}
	if got := storedTranscript(b, s.chat); len(got) != 0 {
		t.Errorf("transcript = %+v, want none", got)
	}
}

func TestSupervisorTriesSessionOptionsStillWaitingWhenTheRunnerEnds(t *testing.T) {
	outOfReach := errors.New("the link to Dash is out of reach")
	b := newBench(t, scripted)
	b.link.chat.optionsErrors = []error{outOfReach, outOfReach, outOfReach}
	b.supervisor.ResultRetry = 200 * time.Millisecond
	s := startScript(t, b)

	s.prints(listing("greet"), doneLine)
	b.waitForResult()

	wantReports(t, s.reports(), listed("greet", ""))
}

func TestSupervisorFinishesAChatWhoseSessionOptionsNeverGetThrough(t *testing.T) {
	b := newBench(t, scripted)
	b.link.setOptionsDown(true)
	s := startScript(t, b)

	s.prints(listing("greet"))
	s.ends()

	if got := b.output.String(); !strings.Contains(got, "could not send the chat's session options") {
		t.Errorf("output = %q, want it to say the options were not sent", got)
	}
}

func TestSupervisorMasksSecretsInSessionOptionsWithinTheRunnersLimits(t *testing.T) {
	const short, long = "s3cret", "fake-long-github-value"
	credentials := personalCredentials()
	credentials.Claude.Token = short
	credentials.GitHub.Token = long
	b := newBench(t, scripted)
	chat := b.server.QueuePersonalTask("Hello?", "chat", credentials)
	b.start()
	b.file("start-" + chat + ".json")
	s := &script{t: t, b: b, chat: chat}

	// Each of these is within the runner's limit and over it once masked, since
	// the marker is longer than the short secret.
	fill := func(filler string, limit int) string { return strings.Repeat(filler, limit-len(short)) + short }
	model := func(id, name, resolved, effort string) string {
		return fmt.Sprintf(`{"id":%q,"name":%q,"resolvedModel":%q,"effortLevels":[%q]}`, id, name, resolved, effort)
	}
	command := func(name, description, hint string, aliases ...string) string {
		return fmt.Sprintf(`{"name":%q,"description":%q,"argumentHint":%q,"aliases":["%s"]}`, name, description, hint, strings.Join(aliases, `","`))
	}
	models := []string{
		model("id-"+short, "name "+short, "full-"+short, "low-"+short),
		model(fill("x", 128), "left out", "full", "low"),
		model("long", fill("n", 128), fill("r", 128), "low"),
	}
	commands := []string{
		command("cmd-"+short, "says "+short, "<"+short+">", "also-"+short, fill("a", 128)),
		command(fill("c", 128), "left out", "", "gone"),
		command("boundary", short+"."+strings.Repeat("é", 124), fill("h", 128), "b"),
		command("cut", "ends in "+long[:10], "takes "+long[:10], "c"),
	}

	s.prints(sessionNaming("model-"+short),
		fmt.Sprintf(`{"type":"session.options","models":[%s],"commands":[%s]}`, strings.Join(models, ","), strings.Join(commands, ",")))
	s.waitForReports(1)
	s.ends()

	current := "model-[redacted]"
	wantReports(t, s.reports(), dash.SessionOptions{
		Models: []dash.SessionModel{
			{ID: "id-[redacted]", Name: "name [redacted]", ResolvedModel: "full-[redacted]", EffortLevels: []string{"low-[redacted]"}},
			{ID: "long", Name: strings.Repeat("n", 122) + "[redac", EffortLevels: []string{"low"}},
		},
		Commands: []dash.SessionCommand{
			{Name: "cmd-[redacted]", Description: "says [redacted]", ArgumentHint: "<[redacted]>", Aliases: []string{"also-[redacted]"}},
			{Name: "boundary", Description: "[redacted]." + strings.Repeat("é", 122), ArgumentHint: strings.Repeat("h", 122) + "[redac", Aliases: []string{"b"}},
			{Name: "cut", Description: "ends in ", ArgumentHint: "takes ", Aliases: []string{"c"}},
		},
		CurrentModel: &current,
	})
}

func TestSupervisorReportsAModelTooLongForDashAsUnknown(t *testing.T) {
	b := newBench(t, scripted)
	s := startScript(t, b)

	s.prints(sessionNaming(strings.Repeat("m", 257)), listing("greet"))
	s.waitForReports(1)
	s.ends()

	wantReports(t, s.reports(), listed("greet", ""))
}
