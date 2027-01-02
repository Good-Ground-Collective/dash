package tasks_test

import (
	"bufio"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/atomicfile"
)

const (
	helperVariable = "BENCH_TASKS_HELPER"
	outputVariable = "BENCH_TASKS_OUT"
	launchPrefix   = "launch-"
	readyFile      = "ready.txt"

	// wholeEnvironmentVariable asks the fake runner to keep its whole
	// environment, which only a test that gives the daemon none of this
	// machine's may do.
	wholeEnvironmentVariable = "BENCH_TASKS_WHOLE_ENVIRONMENT"

	// quietFor is how long a behaviour that is silent on purpose writes nothing,
	// longer than the one-second silence limit the tests give a chat.
	quietFor = 1500 * time.Millisecond
)

// credentialVariables are the variables the fake runner reports when it has them.
var credentialVariables = []string{
	"CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "GH_TOKEN", "GITHUB_TOKEN",
	"FLIGHT_RULES_GITHUB_APP_TOKEN", "FLIGHT_RULES_GITHUB_APP_TOKEN_FILE", "FLIGHT_RULES_GITHUB_APP_SLUG",
	"OTEL_RESOURCE_ATTRIBUTES", "ANTHROPIC_BASE_URL",
	"ANTHROPIC_CUSTOM_HEADERS", "ANTHROPIC_UNIX_SOCKET", "ANTHROPIC_PROFILE", "ANTHROPIC_FEDERATION_RULE_ID",
	"ANTHROPIC_IDENTITY_TOKEN", "ANTHROPIC_IDENTITY_TOKEN_FILE", "CLAUDE_CODE_USE_GATEWAY",
	"CLAUDE_CODE_HOST_CREDS_FILE", "CLAUDE_CODE_OAUTH_TOKEN_FILE_DESCRIPTOR", "CLAUDE_CODE_API_KEY_FILE_DESCRIPTOR",
	"CLAUDE_CODE_OAUTH_REFRESH_TOKEN", "CLAUDE_CODE_SESSION_ACCESS_TOKEN",
	"CLAUDE_CODE_USE_BEDROCK", "CLAUDE_CODE_USE_VERTEX", "CLAUDE_CODE_USE_FOUNDRY", "CLAUDE_CODE_USE_MANTLE",
	"CLAUDE_CODE_USE_ANTHROPIC_AWS", "CLAUDE_CODE_USE_ANTHROPIC_GOOGLE_CLOUD",
	"GH_CONFIG_DIR", "GH_HOST", "GH_ENTERPRISE_TOKEN", "GITHUB_ENTERPRISE_TOKEN",
	"GIT_CONFIG_COUNT", "GIT_CONFIG_KEY_0", "GIT_CONFIG_VALUE_0", "GIT_CONFIG_KEY_1", "GIT_CONFIG_VALUE_1",
	"GIT_CONFIG_KEY_7", "GIT_CONFIG_VALUE_7", "GIT_CONFIG_PARAMETERS", "GIT_ASKPASS", "SSH_ASKPASS",
	"JIRA_OAUTH_TOKEN_FILE", "JIRA_OAUTH_TOKEN", "JIRA_TOKEN", "JIRA_API_TOKEN", "JIRA_API_KEY", "JIRA_EMAIL",
	"JIRA_CLOUD_ID", "JIRA_HOST", "JIRA_REPORTER_ACCOUNT_ID", "ATLASSIAN_API_TOKEN", "CONFLUENCE_API_TOKEN",
}

// runHelper is the fake runner: the test binary started again with the name of
// a scripted behaviour as its script argument. It answers the exit status. The
// deaf behaviour never reads stdin, so a start line longer than the pipe can
// hold cannot be written to it.
func runHelper(behaviour string) int {
	if behaviour == "sleep" {
		time.Sleep(time.Hour)
		return 0
	}

	if behaviour == "ignore-term" {
		signal.Ignore(syscall.SIGTERM)
		keep(os.Getenv(outputVariable), readyFile, "")
		time.Sleep(time.Hour)
		return 0
	}
	if behaviour == "leave-group" {
		return leaveGroupBehind(os.Getenv(outputVariable))
	}

	out := os.Getenv(outputVariable)
	keep(out, launchPrefix+fmt.Sprint(os.Getpid())+".txt", "")
	taskID := os.Getenv("DASH_TASK_ID")
	if behaviour == "deaf" {
		keep(out, "pid-"+taskID+".txt", fmt.Sprint(os.Getpid()))
		time.Sleep(time.Hour)
		return 0
	}
	stdin := bufio.NewReader(os.Stdin)

	start, err := stdin.ReadString('\n')
	if err != nil {
		return 2
	}
	keep(out, "start-"+taskID+".json", start)
	cwd, err := os.Getwd()
	if err != nil {
		return 2
	}
	seen := map[string]string{
		"cwd":               cwd,
		"PATH":              os.Getenv("PATH"),
		"AGENTIC_STATE_DIR": os.Getenv("AGENTIC_STATE_DIR"),
		"DASH_STATE_DIR":    os.Getenv("DASH_STATE_DIR"),
		"DASH_TASK_ID":      taskID,
		"DASH_CLAUDE_PATH":  os.Getenv("DASH_CLAUDE_PATH"),
		"DASH_TASK_SANDBOX": os.Getenv("DASH_TASK_SANDBOX"),
		"INHERITED":         os.Getenv("INHERITED"),
	}
	for _, name := range credentialVariables {
		if value, set := os.LookupEnv(name); set {
			seen[name] = value
		}
	}
	if dir, set := os.LookupEnv("GH_CONFIG_DIR"); set {
		seen["GH_CONFIG_STATE"] = describeFolder(dir)
	}
	if path, set := os.LookupEnv("FLIGHT_RULES_CONFIG"); set {
		seen["FLIGHT_RULES_CONFIG"] = path
		seen["CONFIG_CONTENT"], seen["CONFIG_MODE"] = readConfig(path)
	}
	environment, err := json.Marshal(seen)
	if err != nil {
		return 2
	}
	keep(out, "env-"+taskID+".json", string(environment))
	if os.Getenv(wholeEnvironmentVariable) == "1" {
		whole, err := json.Marshal(os.Environ())
		if err != nil {
			return 2
		}
		keep(out, "environ-"+taskID+".json", string(whole))
	}

	if behaviour == oldRunner {
		return refuseNewerProtocol(start)
	}
	line(`{"type":"ready","protocol":1,"runnerVersion":"test","sdkVersion":"test"}`)
	if status, ran := runRestrictedBehaviour(behaviour, start, stdin, out, taskID); ran {
		return status
	}
	confirmRestriction(start)
	line(`{"type":"future.thing","anything":true}`)

	switch behaviour {
	case "ask-then-done", "ask-then-wait", "ask-then-done-when-told", "ask-on-resume":
		return askForService(behaviour, stdin, out, taskID)
	case "done":
		line(`{"type":"session","sessionId":"session-1","model":"m","pluginErrors":[]}`)
		line(`{"type":"artifact","artifactId":"artifact-1","version":3,"verdict":"accepted"}`)
		line(`{"type":"result","outcome":"done","sessionId":"session-1","answer":"Because.","artifactId":"artifact-1","version":3,"errors":[],"costUsd":0.25,"numTurns":4,"durationMs":10}`)
	case "done-when-released":
		doneWhenReleased(stdin, out, taskID)
	case "idle-then-done-when-released":
		if countLives(out, taskID) == 0 {
			keep(out, fmt.Sprintf("life-%s-1", taskID), "")
			line(`{"type":"session","sessionId":"session-1","model":"m","pluginErrors":[]}`)
			line(`{"type":"idle","sessionId":"session-1"}`)
			return 0
		}
		doneWhenReleased(stdin, out, taskID)
	case "idle-exit":
		line(`{"type":"session","sessionId":"session-1","model":"m","pluginErrors":[]}`)
		line(`{"type":"idle","sessionId":"session-1"}`)
	case "idle-lives":
		idleLives(out, taskID)
	case "idle-then-done":
		return idleThenDone(out, taskID)
	case "chatty":
		for range 8 {
			time.Sleep(200 * time.Millisecond)
			line(`{"type":"future.thing","anything":true}`)
		}
		line(`{"type":"result","outcome":"done","answer":"Still here.","errors":[],"durationMs":10}`)
	case "permission-quiet":
		line(`{"type":"session","sessionId":"session-1","model":"m","pluginErrors":[]}`)
		line(`{"type":"permission.waiting","questionId":"question-1","toolName":"Bash","expiresAt":"2026-12-01T09:15:00Z"}`)
		time.Sleep(quietFor)
		line(`{"type":"permission.settled","questionId":"question-1","decision":"allow"}`)
		line(`{"type":"result","outcome":"done","answer":"ok","errors":[],"durationMs":10}`)
	case "permission-stuck":
		line(`{"type":"session","sessionId":"session-1","model":"m","pluginErrors":[]}`)
		line(`{"type":"permission.waiting","questionId":"question-1","toolName":"Bash","expiresAt":"2026-12-01T09:15:00Z"}`)
		time.Sleep(time.Hour)
	case "settled-then-silent":
		line(`{"type":"session","sessionId":"session-1","model":"m","pluginErrors":[]}`)
		line(`{"type":"permission.waiting","questionId":"question-1","toolName":"Bash","expiresAt":"2026-12-01T09:15:00Z"}`)
		line(`{"type":"permission.settled","questionId":"question-1","decision":"allow"}`)
		return waitForCancel(stdin, out, taskID)
	case "quiet-then-idle":
		line(`{"type":"session","sessionId":"session-1","model":"m","pluginErrors":[]}`)
		time.Sleep(quietFor)
		line(`{"type":"idle","sessionId":"session-1"}`)
	case "permission":
		line(`{"type":"session","sessionId":"session-1","model":"m","pluginErrors":[]}`)
		line(`{"type":"permission.waiting","questionId":"question-1","toolName":"Bash","expiresAt":"2026-12-01T09:15:00Z"}`)
		line(`{"type":"permission.settled","questionId":"question-1","decision":"allow"}`)
		line(`{"type":"result","outcome":"done","answer":"ok","errors":[],"durationMs":10}`)
	case "waiting-for-cancel":
		line(`{"type":"session","sessionId":"session-1","model":"m","pluginErrors":[]}`)
		line(`{"type":"permission.waiting","questionId":"question-1","toolName":"Bash","expiresAt":"2026-12-01T09:15:00Z"}`)
		return waitForCancel(stdin, out, taskID)
	case "failed":
		line(`{"type":"result","outcome":"failed","failureCode":"plugin_error","errors":["plugin broken-one failed to load"],"durationMs":10}`)
		return 1
	case "failed-without-code":
		line(`{"type":"result","outcome":"failed","errors":["something odd"],"durationMs":10}`)
		return 1
	case "timed-out":
		line(`{"type":"result","outcome":"timed_out","errors":["too slow"],"durationMs":10}`)
		return 3
	case "leak":
		_, _ = fmt.Fprintln(os.Stderr, "fell over holding "+os.Getenv("CLAUDE_CODE_OAUTH_TOKEN")+" and "+os.Getenv("GH_TOKEN"))
		return 1
	case "leak-in-chat":
		leakInChat()
		return waitForCancel(stdin, out, taskID)
	case "leak-earlier-life":
		leakEarlierLife(out, taskID)
	case "leak-to-mailbox":
		return leakToMailbox()
	case "leak-jira":
		return leakJira()
	case "ignore-cancel":
		return ignoreCancelUntilTokensGone(stdin)
	case "leak-refreshed-in-delta":
		leakRefreshedInDelta()
		return waitForCancel(stdin, out, taskID)
	case "leak-refreshed-on-stderr":
		_, _ = fmt.Fprintln(os.Stderr, "fell over holding "+refreshedToken())
		return 1
	case "leak-refreshed-in-result":
		line(`{"type":"result","outcome":"failed","errors":["refused ` + refreshedToken() + `"],"durationMs":10}`)
		return 1
	case "leak-refreshed-in-answer":
		line(`{"type":"result","outcome":"done","answer":"it is ` + refreshedToken() + `","errors":[],"durationMs":10}`)
	case "leak-in-answer":
		leakInAnswer()
	case "leak-in-result":
		line(`{"type":"result","outcome":"failed","errors":["refused ` + os.Getenv("CLAUDE_CODE_OAUTH_TOKEN") + ` and ` + os.Getenv("GH_TOKEN") + `"],"durationMs":10}`)
		return 1
	case "leak-in-reading":
		line(`{"type":"rate_limit","status":"holding ` + os.Getenv("CLAUDE_CODE_OAUTH_TOKEN") + `","observedAt":"2026-12-01T09:00:00.000Z"}`)
		time.Sleep(200 * time.Millisecond)
		line(`{"type":"result","outcome":"done","answer":"ok","errors":[],"durationMs":10}`)
	case "rate-limit":
		line(`{"type":"session","sessionId":"session-1","model":"m","pluginErrors":[]}`)
		line(`{"type":"rate_limit","status":"` + strings.Repeat("x", 65) + `","observedAt":"2026-12-01T09:00:00.000Z"}`)
		line(`{"type":"rate_limit","status":"allowed_warning","utilization":0.8,"resetsAt":"2026-12-01T14:00:00.000Z","rateLimitType":"seven_day","observedAt":"2026-12-01T09:00:01.000Z"}`)
		time.Sleep(200 * time.Millisecond)
		line(`{"type":"rate_limit","status":"something_new","observedAt":"2026-12-01T09:00:02.000Z"}`)
		time.Sleep(200 * time.Millisecond)
		line(`{"type":"result","outcome":"done","answer":"ok","errors":[],"durationMs":10}`)
	case "no-result":
		_, _ = fmt.Fprintln(os.Stderr, "the runner fell over, api_key=hunter2hunter2")
		return 1
	case "wait-for-cancel":
		return waitForCancel(stdin, out, taskID)
	case "idle-revoked-then-idle":
		return idleRevokedThenIdle(stdin, out, taskID)
	case "done-after-cancel":
		return doneAfterCancel(stdin, out, taskID)
	case "done-on-release":
		return doneOnRelease(stdin, out, taskID)
	case "revoked-then-idle":
		return revokedThenIdle(stdin, out, taskID)
	case "held-then-idle":
		return heldThenIdle(stdin, out, taskID)
	case "claude-refused-then-idle":
		return gaveUpThenIdle(out, taskID, `{"type":"result","outcome":"failed","failureCode":"claude_auth_failed","errors":["refused"],"durationMs":10}`)
	case "cancelled-unasked-then-idle":
		return gaveUpThenIdle(out, taskID, `{"type":"result","outcome":"cancelled","errors":[],"durationMs":10}`)
	case "idle-line-then-wait":
		return idleLineThenWait(stdin, out, taskID)
	case "done-then-wait":
		return doneThenWait(stdin, out, taskID)
	case "leave-when-token-gone":
		waitForTokenGone()
		return 1
	case "cancel-then-release":
		return cancelThenRelease(stdin, out, taskID)
	case "stubborn":
		return stayWithGrandchild(out, taskID)
	case "converse":
		return converse(stdin, out, taskID)
	case "idle-then-converse":
		if life := countLives(out, taskID) + 1; life == 1 {
			keep(out, fmt.Sprintf("life-%s-%d", taskID, life), "")
			line(`{"type":"session","sessionId":"session-1","model":"m","pluginErrors":[]}`)
			line(`{"type":"idle","sessionId":"session-1"}`)
			return 0
		}
		return converse(stdin, out, taskID)
	case "idle-on-message-then-converse":
		if life := countLives(out, taskID) + 1; life == 1 {
			keep(out, fmt.Sprintf("life-%s-%d", taskID, life), "")
			return idleOnMessage(stdin, out, taskID)
		}
		return converse(stdin, out, taskID)
	case "answer-then-idle":
		return conversation(stdin, out, taskID, true)
	case "flood":
		return flood()
	case scripted:
		return runScripted(stdin, out, taskID)
	case "answer-then-idle-on-release":
		return answerThenIdleOnRelease(stdin, out, taskID)
	}
	return runWantedBehaviour(behaviour, stdin, out, taskID)
}

// doneWhenReleased finishes the task once the test releases it. It ends the
// runner if its input closes first, as it does when the test process is killed,
// so that a runner waiting for a release does not outlive it.
func doneWhenReleased(stdin *bufio.Reader, out, taskID string) {
	go func() {
		_, _ = io.Copy(io.Discard, stdin)
		os.Exit(2)
	}()
	waitForRelease(out, taskID)
	line(`{"type":"result","outcome":"done","answer":"ok","errors":[],"durationMs":10}`)
}

// describeFolder answers the mode of the folder and how many entries it holds
// while the runner lives, which is all the test can see of a folder removed
// afterwards.
func describeFolder(dir string) string {
	info, err := os.Stat(dir)
	if err != nil {
		return err.Error()
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		return err.Error()
	}
	return fmt.Sprintf("%o %d", info.Mode().Perm(), len(entries))
}

// readConfig answers what the flight-rules config holds and its mode while the
// runner lives, which is all the test can see of a file removed afterwards.
func readConfig(path string) (content, mode string) {
	info, err := os.Stat(path)
	if err != nil {
		return err.Error(), ""
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		return err.Error(), ""
	}
	return string(raw), fmt.Sprintf("%o", info.Mode().Perm())
}

// refreshedToken waits for the daemon to replace the token the runner started
// with, and answers the new one.
func refreshedToken() string {
	for {
		raw, err := os.ReadFile(os.Getenv("FLIGHT_RULES_GITHUB_APP_TOKEN_FILE"))
		if err == nil && string(raw) != os.Getenv("GH_TOKEN") {
			return string(raw)
		}
		time.Sleep(5 * time.Millisecond)
	}
}

// idleLives is the behaviour of a chat over several runner lives: the first
// life starts a session and goes idle; every later one goes idle at once, with
// fewer updates than the first.
func idleLives(out, taskID string) {
	life := countLives(out, taskID) + 1
	keep(out, fmt.Sprintf("life-%s-%d", taskID, life), "")
	if life == 1 {
		line(`{"type":"session","sessionId":"session-1","model":"m","pluginErrors":[]}`)
	}
	line(`{"type":"idle","sessionId":"session-1"}`)
}

// countLives counts the lives the runner has had for the task, by their markers.
func countLives(out, taskID string) int {
	lives := 0
	for {
		if _, err := os.Stat(filepath.Join(out, fmt.Sprintf("life-%s-%d", taskID, lives+1))); err != nil {
			return lives
		}
		lives++
	}
}

// idleThenDone goes idle the first time it runs for a chat and finishes the
// chat the next time, as a runner resumed with the session does.
func idleThenDone(out, taskID string) int {
	marker := filepath.Join(out, "idled-"+taskID)
	if _, err := os.Stat(marker); err == nil {
		line(`{"type":"result","outcome":"done","sessionId":"session-1","answer":"Resumed.","errors":[],"costUsd":0.75,"numTurns":3,"durationMs":10}`)
		return 0
	}
	keep(out, "idled-"+taskID, "")
	line(`{"type":"session","sessionId":"session-1","model":"m","pluginErrors":[]}`)
	line(`{"type":"idle","sessionId":"session-1","costUsd":0.25,"numTurns":2}`)
	return 0
}

func waitForCancel(stdin *bufio.Reader, out, taskID string) int {
	for {
		received, err := stdin.ReadString('\n')
		if err != nil {
			return 2
		}
		if strings.Contains(received, `"cancel"`) {
			keep(out, "cancel-"+taskID+".json", received)
			line(`{"type":"result","outcome":"cancelled","errors":[],"durationMs":10}`)
			return 3
		}
	}
}

// stayWithGrandchild starts a process of its own, then ignores every cancel.
func stayWithGrandchild(out, taskID string) int {
	grandchild := exec.Command(os.Args[0], "sleep")
	if err := grandchild.Start(); err != nil {
		return 2
	}
	keep(out, "grandchild-"+taskID+".pid", fmt.Sprint(grandchild.Process.Pid))
	time.Sleep(time.Hour)
	return 0
}

// leaveGroupBehind starts a process in the group it leads, then ends, so the
// group stays after the process that led it is gone.
func leaveGroupBehind(out string) int {
	grandchild := exec.Command(os.Args[0], "sleep")
	if err := grandchild.Start(); err != nil {
		return 2
	}
	keep(out, readyFile, "")
	return 0
}

func line(text string) { _, _ = fmt.Println(text) }

// keep writes what the runner saw for the test to read, and ends the runner
// when it cannot. The file appears whole: it is written under a temporary name,
// which no search for the runner's files matches, and renamed into place.
func keep(dir, name, content string) {
	if dir == "" {
		return
	}
	if err := atomicfile.Write(filepath.Join(dir, name), []byte(content), 0o600); err != nil {
		_, _ = fmt.Fprintln(os.Stderr, err)
		os.Exit(2)
	}
}
