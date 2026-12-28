package mailbox_test

import (
	"context"
	"encoding/json"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"syscall"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/files"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/mailbox"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// alwaysClaimed is a claim that is always held.
type alwaysClaimed struct{}

func (alwaysClaimed) Acquire(context.Context) (bool, error) { return true, nil }
func (alwaysClaimed) Release(context.Context) error         { return nil }

func writeFile(t *testing.T, path, content string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}
}

func link(t *testing.T, target, name string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(name), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(target, name); err != nil {
		t.Fatal(err)
	}
}

func TestForwarderSendsNothingThroughAPlantedLinkOrFromAFIFOOrAHugeFile(t *testing.T) {
	base := t.TempDir()
	run, other := filepath.Join(base, "run"), filepath.Join(base, "other")
	theirs := filepath.Join(other, "s-other", "outbox", "theirs.json")
	writeFile(t, theirs, `{"kind":"mission.decision","id":"theirs"}`)
	link(t, filepath.Join(other, "s-other"), filepath.Join(run, "s-folder"))
	link(t, filepath.Join(other, "s-other", "outbox"), filepath.Join(run, "s-outbox", "outbox"))
	link(t, theirs, filepath.Join(run, "s1", "outbox", "a-link.json"))
	if err := syscall.Mkfifo(filepath.Join(run, "s1", "outbox", "b-fifo.json"), 0o600); err != nil {
		t.Fatal(err)
	}
	writeFile(t, filepath.Join(run, "s1", "outbox", "c-huge.json"), `"`+string(make([]byte, files.MaxFileBytes))+`"`)
	writeFile(t, filepath.Join(run, "s1", "outbox", "d-good.json"), `{"kind":"mission.decision","id":"mine"}`)

	confined, err := files.OpenConfined(run)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = confined.Close() }()

	sent := make(chan string, 10)
	forwarder := &mailbox.Forwarder{
		Root: run, Files: confined, Claim: alwaysClaimed{}, PollInterval: time.Millisecond,
		Send: func(_ context.Context, batch []json.RawMessage) ([]dash.MailboxResult, error) {
			for _, envelope := range batch {
				sent <- string(envelope)
			}
			return make([]dash.MailboxResult, len(batch)), nil
		},
	}
	ctx, cancel := context.WithCancel(t.Context())
	done := make(chan error)
	go func() { done <- forwarder.Run(ctx) }()

	first := <-sent
	cancel()
	if err := <-done; err != nil {
		t.Fatal(err)
	}

	if first != `{"kind":"mission.decision","id":"mine"}` || len(sent) != 0 {
		t.Errorf("sent %q and %d more, want only the run's own envelope", first, len(sent))
	}
	if _, err := os.Stat(theirs); err != nil {
		t.Errorf("another run's envelope: %v, want it left", err)
	}
	waiting, err := forwarder.Waiting(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	if slices.ContainsFunc(waiting, func(path string) bool { return filepath.Ext(path) == ".json" }) {
		t.Errorf("waiting = %v, want the unreadable files set aside", waiting)
	}
}

func TestForwarderRefusesArtifactContentThatIsALink(t *testing.T) {
	base := t.TempDir()
	run := filepath.Join(base, "run")
	secret := filepath.Join(base, "secret")
	writeFile(t, secret, "not the run's")
	hash := "0000000000000000000000000000000000000000000000000000000000000000"
	link(t, secret, filepath.Join(run, "s1", "artifacts", hash))
	writeFile(t, filepath.Join(run, "s1", "outbox", "a.json"),
		artifactEnvelope("0b6f2a3e-5c1d-4e8a-9f27-3d4c5b6a7e81", artifactOne, 1, "s1", hash))

	confined, err := files.OpenConfined(run)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = confined.Close() }()

	uploaded := 0
	forwarder := &mailbox.Forwarder{
		Root: run, Files: confined, Claim: alwaysClaimed{}, PollInterval: time.Millisecond,
		HasContent: func(context.Context, string) (bool, error) { return false, nil },
		UploadContent: func(context.Context, string, string, []byte) error {
			uploaded++
			return nil
		},
		Send: func(_ context.Context, batch []json.RawMessage) ([]dash.MailboxResult, error) {
			return make([]dash.MailboxResult, len(batch)), nil
		},
	}
	ctx, cancel := context.WithCancel(t.Context())
	done := make(chan error)
	go func() { done <- forwarder.Run(ctx) }()

	status := filepath.Join(run, "s1", "inbox", artifactOne+".v1.status.json")
	for deadline := time.Now().Add(20 * time.Second); ; time.Sleep(time.Millisecond) {
		if _, err := os.Stat(status); err == nil {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("timed out waiting for the rejection")
		}
	}
	cancel()
	if err := <-done; err != nil {
		t.Fatal(err)
	}
	if uploaded != 0 {
		t.Errorf("uploaded %d contents, want none through the link", uploaded)
	}
}

type queuedLink struct {
	mailbox.Link
	items []dash.InboxItem
	acked chan []string
}

func (l queuedLink) FetchInbox(context.Context) (dash.InboxBatch, error) {
	return dash.InboxBatch{Items: l.items}, nil
}

func (l queuedLink) AckInbox(_ context.Context, ids []string) (dash.InboxAck, error) {
	select {
	case l.acked <- ids:
	default:
	}
	return dash.InboxAck{Delivered: ids}, nil
}

func (queuedLink) FetchStops(context.Context) ([]standards.AgentStopV1, error) { return nil, nil }

func (queuedLink) FetchPresence(context.Context, string) (dash.Presence, error) {
	return dash.Presence{}, nil
}

type oneRun struct{ mailbox mailbox.Mailbox }

func (r oneRun) Of(sessionID string, _ bool) ([]mailbox.Mailbox, func(), error) {
	if sessionID != "s-run" {
		return nil, func() {}, nil
	}
	return []mailbox.Mailbox{r.mailbox}, func() {}, nil
}

func (oneRun) Ended(string) (bool, error) { return false, nil }
func (oneRun) CacheAway([]byte) error     { return nil }

func TestPollerWritesNoAnswerThroughALinkedInboxAndStillDeliversTheOthers(t *testing.T) {
	base := t.TempDir()
	root, run, outside := filepath.Join(base, "bench"), filepath.Join(base, "run"), filepath.Join(base, "outside")
	writeFile(t, filepath.Join(outside, "keep"), "")
	link(t, outside, filepath.Join(run, "s-run", "inbox"))
	writeFile(t, filepath.Join(root, "s-owner", "session.json"), "{}")

	confined, err := files.OpenConfined(run)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = confined.Close() }()

	acked := make(chan []string, 1)
	name := func(n string) string { return "0b6f2a3e-5c1d-4e8a-9f27-3d4c5b6a7e8" + n + ".answer.json" }
	poller := &mailbox.Poller{
		Root:      root,
		Runs:      oneRun{mailbox.Mailbox{Root: run, Files: confined}},
		Questions: &mailbox.OpenQuestions{Path: filepath.Join(base, "open.json")},
		AwayCache: filepath.Join(base, "away.json"),
		Timing:    mailbox.Timing{BusyPoll: time.Millisecond, IdlePoll: time.Millisecond},
		Link: queuedLink{acked: acked, items: []dash.InboxItem{
			{SessionID: "s-run", FileName: name("1"), Envelope: json.RawMessage(`{}`), AckID: "run-item"},
			{SessionID: "s-owner", FileName: name("2"), Envelope: json.RawMessage(`{}`), AckID: "owner-item"},
		}},
	}
	ctx, cancel := context.WithCancel(t.Context())
	done := make(chan struct{})
	go func() {
		defer close(done)
		poller.Run(ctx)
	}()

	got := <-acked
	cancel()
	<-done

	if diff := cmp.Diff([]string{"owner-item"}, got); diff != "" {
		t.Errorf("acknowledged (-want +got):\n%s", diff)
	}
	if entries, err := os.ReadDir(outside); err != nil || len(entries) != 1 {
		t.Errorf("outside holds %v, %v; want nothing written there", entries, err)
	}
}

type uncheckedRun struct{ oneRun }

func (uncheckedRun) Of(sessionID string, _ bool) ([]mailbox.Mailbox, func(), error) {
	if sessionID != "s-both" {
		return nil, func() {}, nil
	}
	return nil, func() {}, fmt.Errorf("%w: %w", mailbox.ErrRunMailbox, fs.ErrPermission)
}

func TestPollerWritesTheBenchWideCopyAndKeepsTheItemWhenARunCannotBeChecked(t *testing.T) {
	base := t.TempDir()
	root := filepath.Join(base, "bench")
	writeFile(t, filepath.Join(root, "s-both", "session.json"), "{}")
	writeFile(t, filepath.Join(root, "s-owner", "session.json"), "{}")

	acked := make(chan []string, 1)
	name := func(n string) string { return "0b6f2a3e-5c1d-4e8a-9f27-3d4c5b6a7e8" + n + ".answer.json" }
	poller := &mailbox.Poller{
		Root:      root,
		Runs:      uncheckedRun{},
		Questions: &mailbox.OpenQuestions{Path: filepath.Join(base, "open.json")},
		AwayCache: filepath.Join(base, "away.json"),
		Timing:    mailbox.Timing{BusyPoll: time.Millisecond, IdlePoll: time.Millisecond},
		Link: queuedLink{acked: acked, items: []dash.InboxItem{
			{SessionID: "s-both", FileName: name("1"), Envelope: json.RawMessage(`{}`), AckID: "unchecked-item"},
			{SessionID: "s-owner", FileName: name("2"), Envelope: json.RawMessage(`{}`), AckID: "owner-item"},
		}},
	}
	ctx, cancel := context.WithCancel(t.Context())
	done := make(chan struct{})
	go func() {
		defer close(done)
		poller.Run(ctx)
	}()

	got := <-acked
	cancel()
	<-done

	if diff := cmp.Diff([]string{"owner-item"}, got); diff != "" {
		t.Errorf("acknowledged (-want +got):\n%s", diff)
	}
	if _, err := os.Stat(filepath.Join(root, "s-both", "inbox", name("1"))); err != nil {
		t.Errorf("the bench-wide copy: %v", err)
	}
}
