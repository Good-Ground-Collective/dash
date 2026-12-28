package command_test

import (
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/runstate"
)

const victimQuestion = "c0000000-0000-4000-8000-000000000001"

// plantWaiting leaves a question and a heartbeat of the session waiting in a
// run's folder.
func plantWaiting(t *testing.T, state runstate.State, session string) {
	t.Helper()
	question := filepath.Join(state.MailboxRoot(), session, "outbox", "question.json")
	beats := filepath.Join(state.HooksRoot(), "outbox", session+".jsonl")
	for path, content := range map[string]string{
		question: `{"schemaVersion":"1.0","kind":"agent.question","id":"` + victimQuestion + `","emittedAt":"2026-12-04T10:00:00Z","payload":{"sessionId":"` + session + `"}}`,
		beats:    `{"schemaVersion":"1.0","kind":"agent.heartbeat","id":"` + session + `-1","emittedAt":"2026-12-04T10:00:00Z","payload":{"sessionId":"` + session + `","seq":1,"harness":"claude-code","status":"working"}}` + "\n",
	} {
		if err := errors.Join(os.MkdirAll(filepath.Dir(path), 0o700), os.WriteFile(path, []byte(content), 0o600)); err != nil {
			t.Fatal(err)
		}
	}
}

// replaceByLink puts a link to target where the run has its folder.
func replaceByLink(t *testing.T, folder, target string) {
	t.Helper()
	if err := errors.Join(os.RemoveAll(folder), os.Symlink(target, folder)); err != nil {
		t.Fatal(err)
	}
}

func filesUnder(t *testing.T, dir string) []string {
	t.Helper()
	var found []string
	err := filepath.WalkDir(dir, func(path string, _ os.DirEntry, err error) error {
		found = append(found, path)
		return err
	})
	if err != nil {
		t.Fatal(err)
	}
	return found
}

func TestServeTouchesNothingBehindALinkInPlaceOfAnEndedRunsFolder(t *testing.T) {
	folders := []string{"", "state", filepath.Join("state", "agentic"), filepath.Join("state", "dash")}
	for _, folder := range folders {
		for _, toSibling := range []bool{false, true} {
			for _, expired := range []bool{false, true} {
				name := filepath.Join("run", folder) + " linked outside"
				if toSibling {
					name = filepath.Join("run", folder) + " linked to a sibling"
				}
				if expired {
					name += " a week ago"
				}
				t.Run(name, func(t *testing.T) {
					b := newRunBench(t, writingScript)
					b.daemon.RunLastTry = shortTry
					evil := b.openRun(t, "task-evil")
					victim := runstate.State{Dir: filepath.Join(t.TempDir(), "outside")}
					if toSibling {
						victim = b.openRun(t, "task-sibling")
					}
					plantWaiting(t, victim, "s-victim")
					replaceByLink(t, filepath.Join(evil.Dir, folder), filepath.Join(victim.Dir, folder))
					ago := time.Hour
					if expired {
						ago = 8 * 24 * time.Hour
					}
					b.endRun(t, "task-evil", ago)
					before := filesUnder(t, victim.Dir)

					b.start(t)
					if toSibling {
						b.stateRemoved(t, "task-sibling")
					}
					if expired {
						b.stateRemoved(t, "task-evil")
						waitFor(t, "the folder to be deleted", func() bool { return len(b.setAside(t)) == 0 })
					} else {
						waitFor(t, "the daemon to say what it does with the run", func() bool {
							said := b.said.String()
							return strings.Contains(said, "task task-evil: could not open its state folders") ||
								strings.Contains(said, "keeping the state folders of task task-evil")
						})
					}
					b.morePolls(t)
					b.stop()

					want := 0
					if toSibling {
						want = 1
					}
					if questions, beats := b.server.MailboxDeliveries(), b.server.Deliveries(); questions != want || beats != want {
						t.Errorf("Dash was sent %d envelopes and %d heartbeats, want %d of each", questions, beats, want)
					}
					if !toSibling && !slices.Equal(before, filesUnder(t, victim.Dir)) {
						t.Errorf("the link's target holds %q, want %q", filesUnder(t, victim.Dir), before)
					}
					if reported := strings.Contains(b.said.String(), "task task-evil: removing its state folders"); reported != expired {
						t.Errorf("removal reported = %v, want %v:\n%s", reported, expired, b.said.String())
					}
				})
			}
		}
	}
}

// swappingScript has the runs named by a file in the marker folder move their
// own folder away and put a link to the target the file holds in its place.
// The other runs go on as writingScript does.
var swappingScript = strings.Replace(writingScript, "n=${DASH_TASK_ID##*-}", `if [ -e "$MARKER/evil-$DASH_TASK_ID" ]; then
target=$(cat "$MARKER/evil-$DASH_TASK_ID")
session="s-$DASH_TASK_ID"
run=$(dirname "$(dirname "$AGENTIC_STATE_DIR")")
echo '{"type":"session","sessionId":"'$session'","model":"m","pluginErrors":[]}'
until [ -e "$target/state/agentic" ]; do sleep 0.02; done
mkdir -p "$target/state/agentic/$session"
mv "$run" "$MARKER/aside"
ln -s "$target" "$run"
touch "$MARKER/swapped"
while [ ! -e "$MARKER/finish" ]; do sleep 0.02; done
echo '{"type":"result","outcome":"done","answer":"ok","errors":[],"durationMs":1}'
exit
fi
n=${DASH_TASK_ID##*-}`, 1)

func TestServeWritesNothingThroughALinkARunPutsInPlaceOfItsFolder(t *testing.T) {
	for _, toSibling := range []bool{false, true} {
		name := "outside"
		if toSibling {
			name = "sibling"
		}
		t.Run(name, func(t *testing.T) {
			b := newRunBench(t, swappingScript)
			b.server.SetCapacity(2)
			b.server.SetPresence(true, nil)
			evil := b.server.QueueTask("evil")
			healthy := b.server.QueueTask("healthy")
			target := filepath.Join(b.template.States.Dir, healthy)
			if !toSibling {
				target = filepath.Join(t.TempDir(), "outside")
				if err := os.MkdirAll(filepath.Join(target, "state", "agentic"), 0o700); err != nil {
					t.Fatal(err)
				}
			}
			if err := os.WriteFile(filepath.Join(b.where.marker, "evil-"+evil), []byte(target), 0o600); err != nil {
				t.Fatal(err)
			}

			b.start(t)
			b.where.read(t, "swapped")
			healthyMailbox, _ := b.roots(t, healthy)
			waitFor(t, "both sessions to be bound", func() bool {
				_, first, err := b.template.States.Holder("s-" + evil)
				_, second, otherErr := b.template.States.Holder("s-" + healthy)
				return err == nil && otherErr == nil && first && second
			})
			b.queueFor(1, "s-"+evil)
			b.queueFor(2, "s-"+healthy)
			waitFor(t, "the healthy run's items", func() bool { return len(inbox(t, healthyMailbox, "s-"+healthy)) == 4 })
			asked := len(b.server.PresenceRequests())
			waitFor(t, "more presence polls", func() bool { return len(b.server.PresenceRequests()) > asked+2 })
			b.morePolls(t)

			if got := filesUnder(t, filepath.Join(target, "state", "agentic", "s-"+evil)); len(got) != 1 {
				t.Errorf("written through the link: %q", got[1:])
			}
			if _, err := os.Lstat(filepath.Join(target, "state", "dash", "away.json")); !toSibling && err == nil {
				t.Error("the away flag was written through the link")
			}
			for _, id := range b.acknowledged() {
				if strings.HasSuffix(id, "1") {
					t.Errorf("acknowledged %s, an item of the run whose folder is a link", id)
				}
			}

			b.finish(t)
			waitFor(t, "the masking of the linked mailbox to be refused", func() bool {
				return strings.Contains(b.said.String(), "task "+evil+": mask what the run left in the mailbox")
			})
			b.stateRemoved(t, healthy)
			waitFor(t, "the folder to be deleted", func() bool { return len(b.setAside(t)) == 0 })
			b.stop()
			if got := b.server.MailboxDeliveries(); got != 3 {
				t.Errorf("Dash was sent %d envelopes, want the healthy run's three once each", got)
			}
		})
	}
}

func TestServeSettlesAnItemNobodyHoldsWhateverARunPutInPlaceOfItsMailbox(t *testing.T) {
	const session = "s-nobody"
	replaceByFile := func(path string) error { return errors.Join(os.RemoveAll(path), os.WriteFile(path, nil, 0o600)) }
	link := func(path, target string) error {
		return errors.Join(os.RemoveAll(path), os.MkdirAll(filepath.Dir(path), 0o700), os.Symlink(target, path))
	}
	outside := t.TempDir()
	tests := []struct {
		name  string
		spoil func(state runstate.State) error
	}{
		{"the run's folder is a link", func(s runstate.State) error { return link(s.Dir, outside) }},
		{"the run's folder is a file", func(s runstate.State) error { return replaceByFile(s.Dir) }},
		{"the state folder is a link", func(s runstate.State) error { return link(filepath.Dir(s.MailboxRoot()), outside) }},
		{"the mailbox is a link", func(s runstate.State) error { return link(s.MailboxRoot(), outside) }},
		{"the mailbox is a link to itself", func(s runstate.State) error { return link(s.MailboxRoot(), "agentic") }},
		{"the mailbox is a file", func(s runstate.State) error { return replaceByFile(s.MailboxRoot()) }},
		{"the session's folder is a link", func(s runstate.State) error { return link(filepath.Join(s.MailboxRoot(), session), outside) }},
		{"the session's inbox is a link", func(s runstate.State) error { return link(filepath.Join(s.MailboxRoot(), session, "inbox"), outside) }},
		{"the session's inbox is a file", func(s runstate.State) error {
			folder := filepath.Join(s.MailboxRoot(), session)
			return errors.Join(os.MkdirAll(folder, 0o700), replaceByFile(filepath.Join(folder, "inbox")))
		}},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			b := newRunBench(t, writingScript)
			b.server.SetOutage(true)
			state := b.openRun(t, "task-hostile")
			plantWaiting(t, state, "s-hostile")
			if err := test.spoil(state); err != nil {
				t.Fatal(err)
			}

			b.start(t)
			answerID, answer := answerFor(4, session)
			b.server.QueueAnswer(answer)
			stopID, stop := stopFor(4, session)
			b.server.QueueStop(stop)
			waitFor(t, "the answer to be acknowledged", func() bool { return slices.Contains(b.acknowledged(), answerID) })
			b.morePolls(t)
			b.stop()

			if slices.Contains(b.acknowledged(), stopID) {
				t.Error("acknowledged the stop, which another machine may own")
			}
			if log, err := os.ReadFile(b.state.RelayLog()); err != nil || strings.Contains(string(log), stopID) {
				t.Errorf("relay log = %s, %v; want the stop left alone as on a healthy bench", log, err)
			}
			if _, held, err := b.template.States.State("task-hostile"); err != nil || !held {
				t.Errorf("held = %v, %v; want the hostile run there all along", held, err)
			}
		})
	}
}

func TestServeKeepsAnItemNobodyIsBoundToWhileARunCannotBeLookedInto(t *testing.T) {
	skipIfModesAreIgnored(t)
	b := newRunBench(t, writingScript)
	state := b.openRun(t, "task-locked")
	unlock := lock(t, state.MailboxRoot())

	b.start(t)
	answerID, answer := answerFor(4, "s-nobody")
	b.server.QueueAnswer(answer)
	b.morePolls(t)
	if slices.Contains(b.acknowledged(), answerID) {
		t.Error("acknowledged an item the locked run may hold")
	}

	unlock()
	waitFor(t, "the answer to be acknowledged", func() bool { return slices.Contains(b.acknowledged(), answerID) })
	b.stop()
}
