package tasks_test

import (
	"bufio"
	"encoding/json"
	"fmt"
	"io"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/harness"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// The behaviours of the fake runner that are about the restriction. Every other
// behaviour confirms the restriction of its start line, when it has one, and
// then does as it always does.
const (
	oldRunner              = "old-runner"
	wrongPlugins           = "confirm-other-plugins"
	wrongServers           = "confirm-other-servers"
	confirmOnRelease       = "confirm-on-release"
	confirmThenUnconfirmed = "confirm-then-unconfirmed"
	unconfirmedSilent      = "unconfirmed-silent"
	unconfirmedExit        = "unconfirmed-exit"
	unconfirmedSession     = "unconfirmed-session"
	unconfirmedDone        = "unconfirmed-done"
	unconfirmedIdle        = "unconfirmed-idle"
	unconfirmedUnknown     = "unconfirmed-unknown-line"
	unconfirmedOptions     = "unconfirmed-session-options"
	unconfirmedGarbage     = "unconfirmed-garbage"
	unconfirmedFailed      = "unconfirmed-failed"
	unconfirmedUntilCancel = "unconfirmed-until-cancel"

	earlyPrefix = "early-"
)

type helperStart struct {
	Protocol    int `json:"protocol"`
	Restriction *struct {
		DisablePlugins []string                   `json:"disablePlugins"`
		OnlyMCPServers map[string]json.RawMessage `json:"onlyMcpServers"`
	} `json:"restriction"`
}

func readHelperStart(start string) helperStart {
	var read helperStart
	if err := json.Unmarshal([]byte(start), &read); err != nil {
		_, _ = fmt.Fprintln(os.Stderr, err)
		os.Exit(2)
	}
	return read
}

// confirmRestriction writes the confirmation a runner owes a start line with a
// restriction, and nothing for one without.
func confirmRestriction(start string) {
	if restriction := readHelperStart(start).Restriction; restriction != nil {
		confirm(restriction.DisablePlugins, slices.Collect(maps.Keys(restriction.OnlyMCPServers)))
	}
}

func confirm(disabled, servers []string) {
	encoded, err := json.Marshal(map[string]any{
		"type":            "restriction.applied",
		"disabledPlugins": append([]string{}, disabled...),
		"mcpServers":      append([]string{}, servers...),
	})
	if err != nil {
		os.Exit(2)
	}
	line(string(encoded))
}

// refuseNewerProtocol is a runner from before the restriction, which takes only
// protocol 1.
func refuseNewerProtocol(start string) int {
	if readHelperStart(start).Protocol != 1 {
		_, _ = fmt.Fprintln(os.Stderr, "Invalid start line: protocol: expected 1")
		return 2
	}
	return 0
}

// runRestrictedBehaviour runs the behaviour that is about the restriction, and
// answers whether behaviour is one.
func runRestrictedBehaviour(behaviour, start string, stdin *bufio.Reader, out, taskID string) (int, bool) {
	const session = `{"type":"session","sessionId":"session-1","model":"m","pluginErrors":[]}`
	const done = `{"type":"result","outcome":"done","sessionId":"session-1","answer":"Because.","errors":[],"durationMs":10}`
	const idle = `{"type":"idle","sessionId":"session-1"}`

	switch behaviour {
	case wrongPlugins:
		restriction := readHelperStart(start).Restriction
		confirm(restriction.DisablePlugins[1:], slices.Collect(maps.Keys(restriction.OnlyMCPServers)))
		line(done)
	case wrongServers:
		confirm(readHelperStart(start).Restriction.DisablePlugins, []string{"usersrv"})
		line(done)
	case confirmOnRelease:
		return confirmLate(start, stdin, out, taskID), true
	case confirmThenUnconfirmed:
		if countLives(out, taskID) == 0 {
			keep(out, fmt.Sprintf("life-%s-1", taskID), "")
			confirmRestriction(start)
			line(session)
			line(idle)
			return 0, true
		}
		line(session)
		line(done)
	case unconfirmedSilent:
	case unconfirmedExit:
		return 0, true
	case unconfirmedSession:
		line(session)
		line(done)
	case unconfirmedDone:
		line(done)
	case unconfirmedIdle:
		line(idle)
	case unconfirmedOptions:
		line(`{"type":"session.options","models":[],"commands":[]}`)
		line(done)
	case unconfirmedUnknown:
		line(`{"type":"future.thing","anything":true}`)
	case unconfirmedGarbage:
		line(`not a line`)
	case unconfirmedFailed:
		line(`{"type":"result","outcome":"failed","errors":["claude is too old for ` + os.Getenv("CLAUDE_CODE_OAUTH_TOKEN") + `"],"durationMs":10}`)
		return 1, true
	case unconfirmedUntilCancel:
		received, err := stdin.ReadString('\n')
		if err != nil {
			return 2, true
		}
		keep(out, "cancel-"+taskID+".json", received)
		confirmRestriction(start)
		line(session)
		line(done)
	default:
		return 0, false
	}
	time.Sleep(time.Hour)
	return 0, true
}

// confirmLate confirms only once the test releases it, keeping apart whatever
// the daemon wrote before that, and then converses.
func confirmLate(start string, stdin *bufio.Reader, out, taskID string) int {
	var confirmed atomic.Bool
	later, forward := io.Pipe()
	go func() {
		for {
			received, err := stdin.ReadString('\n')
			if err != nil {
				_ = forward.CloseWithError(err)
				return
			}
			if !confirmed.Load() {
				appendTo(out, earlyPrefix+taskID, received)
			}
			if _, err := io.WriteString(forward, received); err != nil {
				return
			}
		}
	}()

	waitForRelease(out, taskID)
	confirmed.Store(true)
	confirmRestriction(start)
	return converse(bufio.NewReader(later), out, taskID)
}

// restrictedCredentials are those of a person who did not pair the bench.
func restrictedCredentials() dash.RunCredentials {
	credentials := personalCredentials()
	credentials.Restricted = true
	return credentials
}

// heartbeatsServers are the servers the bench's heartbeats plugin lists.
func heartbeatsServers() map[string]harness.MCPServer {
	return map[string]harness.MCPServer{"dash": {
		Command:    "/plugins/dash-heartbeats/scripts/dash-mcp.sh",
		Args:       []string{},
		Env:        map[string]string{"CLAUDE_PLUGIN_ROOT": "/plugins/dash-heartbeats", "CLAUDE_PLUGIN_DATA": "/data/heartbeats"},
		AlwaysLoad: true,
	}}
}

// restrictedBench is a bench whose Claude Code has plugins and the heartbeats
// plugin's server.
func restrictedBench(t *testing.T, behaviour string) *bench {
	t.Helper()

	b := newBench(t, behaviour)
	b.supervisor.Plugins = staticPlugins{
		enabled: []string{"dash-heartbeats@dash", "flight-rules@flight-rules", "superpowers@claude-plugins-official"},
		servers: heartbeatsServers(),
	}
	return b
}

func wantRestriction(disabled []any, servers map[string]any) map[string]any {
	return map[string]any{"disablePlugins": disabled, "onlyMcpServers": servers}
}

func TestSupervisorRestrictsOnlyAPersonalRunOfSomeoneElse(t *testing.T) {
	restriction := wantRestriction(
		[]any{"flight-rules@flight-rules", "superpowers@claude-plugins-official"},
		map[string]any{"plugin:dash-heartbeats:dash": map[string]any{
			"command":    "/plugins/dash-heartbeats/scripts/dash-mcp.sh",
			"args":       []any{},
			"env":        map[string]any{"CLAUDE_PLUGIN_ROOT": "/plugins/dash-heartbeats", "CLAUDE_PLUGIN_DATA": "/data/heartbeats"},
			"alwaysLoad": true,
		}},
	)
	restrictedAgent := agentCredentials()
	restrictedAgent.Restricted = true

	cases := []struct {
		name         string
		kind         string
		agent        bool
		credentials  dash.RunCredentials
		wantProtocol float64
		want         any
	}{
		{"restricted research", "research", false, restrictedCredentials(), 2, restriction},
		{"a restricted chat", "chat", false, restrictedCredentials(), 2, restriction},
		{"the pairer's own research", "research", false, personalCredentials(), 1, nil},
		{"the pairer's own chat", "chat", false, personalCredentials(), 1, nil},
		{"an agent's run", "research", true, restrictedAgent, 1, nil},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			behaviour := "done"
			if tc.kind == "chat" {
				behaviour = "idle-exit"
			}
			b := restrictedBench(t, behaviour)
			var taskID string
			if tc.agent {
				taskID = b.server.QueueAgentTask("Why?", tc.kind, testAgentID, tc.credentials)
			} else {
				taskID = b.server.QueuePersonalTask("Why?", tc.kind, tc.credentials)
			}
			b.start()

			_, start := b.runnerFiles(taskID)
			waitFor(t, "the run to end", func() bool { return b.server.IsResumable(taskID) || len(b.server.TaskResults()) > 0 })

			if got := start["protocol"]; got != tc.wantProtocol {
				t.Errorf("start line protocol = %v, want %v", got, tc.wantProtocol)
			}
			if diff := cmp.Diff(tc.want, start["restriction"]); diff != "" {
				t.Errorf("start line restriction differs (-want +got):\n%s", diff)
			}
			if _, present := start["agent"]; present != tc.agent {
				t.Errorf("start line has an agent: %v, want %v", present, tc.agent)
			}
			for _, result := range b.results() {
				if result.Payload.Outcome != standards.TaskResultV1PayloadOutcomeDone {
					t.Errorf("result = %q %+v, want done", result.Payload.Outcome, result.Payload.Failure)
				}
			}
		})
	}
}

func TestSupervisorRestrictsARunWithoutTheHeartbeatsPlugin(t *testing.T) {
	b := newBench(t, "done")
	b.supervisor.Plugins = staticPlugins{enabled: []string{"flight-rules@flight-rules"}}
	taskID := b.server.QueuePersonalTask("Why?", "research", restrictedCredentials())
	b.start()

	if got := b.waitForResult().Payload; got.Outcome != standards.TaskResultV1PayloadOutcomeDone {
		t.Fatalf("result = %q %+v, want done", got.Outcome, got.Failure)
	}
	_, start := b.runnerFiles(taskID)
	want := wantRestriction([]any{"flight-rules@flight-rules"}, map[string]any{})
	if diff := cmp.Diff(want, start["restriction"]); diff != "" {
		t.Errorf("start line restriction differs (-want +got):\n%s", diff)
	}
}

func TestSupervisorStartsNoRunnerForARunItCannotRestrict(t *testing.T) {
	tooMany := make([]string, 51)
	for i := range tooMany {
		tooMany[i] = fmt.Sprintf("p%d@m", i+1)
	}

	cases := []struct {
		name    string
		plugins staticPlugins
		want    string
	}{
		{"the plugins cannot be listed", staticPlugins{err: fmt.Errorf("claude would not answer")}, "claude would not answer"},
		{"more plugins than a run turns off", staticPlugins{enabled: tooMany}, "plugins to turn off"},
		{
			"a heartbeats server that cannot start",
			staticPlugins{enabled: []string{"dash-heartbeats@dash"}, serversErr: fmt.Errorf("no command for the server")},
			"no command for the server",
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			b := newBench(t, "done")
			b.supervisor.Plugins = tc.plugins
			b.server.QueuePersonalTask("Why?", "research", restrictedCredentials())
			b.start()

			got := b.waitForResult().Payload
			if got.Failure == nil || got.Failure.Code != "runner_error" || !strings.Contains(got.Failure.Message, tc.want) {
				t.Errorf("result = %q %+v, want failed runner_error with %q", got.Outcome, got.Failure, tc.want)
			}
			if started := b.runner.started(); started != 0 {
				t.Errorf("started %d runners, want 0", started)
			}
		})
	}
}

// wantNothingFromTheRunner checks that Dash heard nothing of what an
// unconfirmed runner wrote.
func wantNothingFromTheRunner(t *testing.T, b *bench, taskID string) {
	t.Helper()

	for _, update := range b.updates() {
		if update.Payload.State == "resumable" || update.Payload.SessionID != nil {
			t.Errorf("update = %+v, want no session and no resumable chat", update.Payload)
		}
	}
	if b.server.IsResumable(taskID) {
		t.Error("the chat is resumable, want it ended")
	}
	if transcript := b.server.ChatTranscript(taskID); len(transcript) != 0 {
		t.Errorf("transcript = %+v, want none", transcript)
	}
	if options := b.server.ChatSessionOptions(taskID); len(options) != 0 {
		t.Errorf("session options = %+v, want none", options)
	}
}

func TestSupervisorFailsARestrictedRunItsRunnerDoesNotConfirm(t *testing.T) {
	cases := []struct {
		behaviour string
		want      string
	}{
		{oldRunner, "protocol: expected 1"},
		{wrongPlugins, ""},
		{wrongServers, ""},
		{unconfirmedSilent, ""},
		{unconfirmedExit, ""},
		{unconfirmedSession, ""},
		{unconfirmedDone, ""},
		{unconfirmedIdle, ""},
		{unconfirmedUnknown, ""},
		{unconfirmedOptions, ""},
		{unconfirmedGarbage, ""},
		{unconfirmedFailed, "claude is too old for [redacted]"},
	}
	for _, kind := range []string{"research", "chat"} {
		for _, tc := range cases {
			t.Run(kind+" "+tc.behaviour, func(t *testing.T) {
				b := restrictedBench(t, tc.behaviour)
				b.supervisor.CancelGrace = time.Hour
				if tc.behaviour == unconfirmedSilent {
					b.supervisor.RestrictionWait = 200 * time.Millisecond
				}
				taskID := b.server.QueuePersonalTask("Why?", kind, restrictedCredentials())
				b.start()

				got := b.waitForResult().Payload
				if got.Outcome != standards.TaskResultV1PayloadOutcomeFailed || got.Failure == nil || got.Failure.Code != "runner_error" {
					t.Fatalf("result = %q %+v, want failed runner_error", got.Outcome, got.Failure)
				}
				if message := got.Failure.Message; !strings.HasPrefix(message, "the runner did not confirm the restriction") || !strings.Contains(message, tc.want) {
					t.Errorf("failure message = %q, want it to say the restriction is unconfirmed, with %q", message, tc.want)
				}
				wantNoCredential(t, "failure message", got.Failure.Message)
				if got.Answer != nil {
					t.Errorf("answer = %q, want none", *got.Answer)
				}
				wantNothingFromTheRunner(t, b, taskID)
			})
		}
	}
}

func TestSupervisorHoldsAResumedRestrictedChatToItsConfirmation(t *testing.T) {
	cases := []struct {
		behaviour string
		want      standards.TaskResultV1PayloadOutcome
	}{
		{"idle-then-done", standards.TaskResultV1PayloadOutcomeDone},
		{confirmThenUnconfirmed, standards.TaskResultV1PayloadOutcomeFailed},
	}
	for _, tc := range cases {
		t.Run(tc.behaviour, func(t *testing.T) {
			b := restrictedBench(t, tc.behaviour)
			chat := b.server.QueuePersonalTask("Why?", "chat", restrictedCredentials())
			b.start()
			waitFor(t, "the chat to be reported resumable", func() bool { return b.server.IsResumable(chat) })

			b.server.ResumeChat(chat)
			got := b.waitForResult().Payload

			if got.Outcome != tc.want {
				t.Errorf("result = %q %+v, want %q", got.Outcome, got.Failure, tc.want)
			}
			if _, start := b.runnerFiles(chat); start["protocol"] != float64(2) || start["resumeSessionId"] != "session-1" {
				t.Errorf("resumed start line = %v, want a restricted resume", start)
			}
		})
	}
}

func TestSupervisorGivesAnUnconfirmedRunnerNoOwnerMessage(t *testing.T) {
	b := restrictedBench(t, confirmOnRelease)
	chat := b.server.QueuePersonalTask("Why?", "chat", restrictedCredentials())
	b.server.SendUrgentChatMessage(chat, "hello")
	b.start()
	b.runnerFiles(chat)

	time.Sleep(200 * time.Millisecond)
	if err := os.WriteFile(filepath.Join(b.out, releasePrefix+chat), nil, 0o600); err != nil {
		t.Fatal(err)
	}

	if got := b.file(receivedPrefix + chat + ".jsonl"); !strings.Contains(got, "hello") {
		t.Errorf("messages received = %q, want the owner's", got)
	}
	if early, err := os.ReadFile(filepath.Join(b.out, earlyPrefix+chat)); err == nil {
		t.Errorf("written before the confirmation = %q, want nothing", early)
	}
}

func TestSupervisorKeepsTheOwnersCancelOfAnUnconfirmedRun(t *testing.T) {
	b := restrictedBench(t, unconfirmedUntilCancel)
	taskID := b.server.QueuePersonalTask("Why?", "research", restrictedCredentials())
	b.start()
	b.runnerFiles(taskID)

	b.server.RequestTaskCancel(taskID)
	got := b.waitForResult().Payload

	if got.Outcome != standards.TaskResultV1PayloadOutcomeCancelled || got.Answer != nil {
		t.Errorf("result = %q %+v, want cancelled with no answer", got.Outcome, got.Failure)
	}
	wantNothingFromTheRunner(t, b, taskID)
}
