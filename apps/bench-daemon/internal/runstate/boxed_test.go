package runstate_test

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"testing"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/runstate"
)

func boxedIn(t *testing.T, store *runstate.Store, taskID string) bool {
	t.Helper()
	state, held, err := store.State(taskID)
	if err != nil || !held {
		t.Fatalf("State(%q) = %v, %v; want the run", taskID, held, err)
	}
	return state.Boxed
}

func TestARunStaysBoxed(t *testing.T) {
	cases := []struct {
		name   string
		ledger string
	}{
		{"the ledger as written", ""},
		{"a damaged ledger", "{"},
		{"a ledger an earlier version rewrote", `{"runs":[{"taskId":"task-1","dir":DIR}]}`},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			store := newStore(t)
			if _, err := store.OpenBoxed("task-1"); err != nil {
				t.Fatal(err)
			}
			if tc.ledger != "" {
				dir, err := json.Marshal(filepath.Join(store.Dir, "task-1"))
				if err != nil {
					t.Fatal(err)
				}
				content := []byte(tc.ledger)
				if tc.ledger != "{" {
					content = []byte(`{"runs":[{"taskId":"task-1","dir":` + string(dir) + `}]}`)
				}
				if err := os.WriteFile(filepath.Join(store.Dir, "ledger.json"), content, 0o600); err != nil {
					t.Fatal(err)
				}
			}
			later := &runstate.Store{Dir: store.Dir}

			if !boxedIn(t, later, "task-1") {
				t.Error("the run is no longer boxed, want it marked")
			}
			if state := open(t, later, "task-1"); !state.Boxed {
				t.Error("Open() took the mark away, want it kept")
			}
		})
	}
}

func TestABoxedRunCannotTakeASessionThatIsNotItsOwn(t *testing.T) {
	shared := t.TempDir()
	for _, path := range []string{
		filepath.Join(shared, "in-mailbox"),
		filepath.Join(shared, "outbox", "in-outbox.jsonl"),
		filepath.Join(shared, "sessions", "in-sessions.json"),
	} {
		if err := errors.Join(os.MkdirAll(filepath.Dir(path), 0o700), os.WriteFile(path, nil, 0o600)); err != nil {
			t.Fatal(err)
		}
	}
	store := newStore(t)
	store.Shared = []string{shared}
	open(t, store, "goes-on")
	open(t, store, "ended")
	open(t, store, "removed")
	if _, err := store.OpenBoxed("box"); err != nil {
		t.Fatal(err)
	}
	if err := errors.Join(
		store.Bind("goes-on", "s.going"), store.Bind("ended", "s-ended"), store.End("ended"),
		store.Bind("removed", "s-removed"), store.End("removed"), store.Remove("removed"),
	); err != nil {
		t.Fatal(err)
	}

	for _, session := range []string{"s.going", "s_going", "s-ended", "s-removed", "in-mailbox", "in-outbox", "in-sessions"} {
		if err := store.Bind("box", session); !errors.Is(err, runstate.ErrSessionRefused) {
			t.Errorf("Bind(box, %q) = %v, want ErrSessionRefused", session, err)
		}
	}
	if err := errors.Join(store.Bind("box", "s-fresh"), store.Bind("box", "s-fresh"), store.BindNamed("box", "in-outbox")); err != nil {
		t.Fatalf("binding its own and a named session = %v, want none", err)
	}

	state, _, err := store.State("box")
	if err != nil {
		t.Fatal(err)
	}
	if diff := cmp.Diff([]string{"s-fresh", "in-outbox"}, state.Sessions); diff != "" {
		t.Errorf("sessions (-want +got):\n%s", diff)
	}
}

func TestABoxedRunCannotPushOtherRunsSessionsOutOfTheLedger(t *testing.T) {
	store := newStore(t)
	open(t, store, "host")
	if err := errors.Join(store.Bind("host", "s-host"), store.End("host"), store.Remove("host")); err != nil {
		t.Fatal(err)
	}
	if _, err := store.OpenBoxed("box"); err != nil {
		t.Fatal(err)
	}

	for i := range 1001 {
		if err := store.Bind("box", fmt.Sprintf("made-up-%d", i)); err != nil && !errors.Is(err, runstate.ErrSessionRefused) {
			t.Fatal(err)
		}
	}
	state, _, err := store.State("box")
	if err != nil || len(state.Sessions) != 100 {
		t.Fatalf("the boxed run holds %d sessions, %v; want 100", len(state.Sessions), err)
	}
	if err := errors.Join(store.Bind("box", "made-up-0"), store.BindNamed("box", "s-named")); err != nil {
		t.Errorf("binding a held and a named session at the limit = %v, want none", err)
	}
	if err := errors.Join(store.End("box"), store.Remove("box")); err != nil {
		t.Fatal(err)
	}

	if ended, err := store.SessionEnded("s-host"); err != nil || !ended {
		t.Errorf("SessionEnded(s-host) = %t, %v; want the removed host run's session remembered", ended, err)
	}
	if _, err := store.OpenBoxed("another"); err != nil {
		t.Fatal(err)
	}
	if err := store.Bind("another", "s-host"); !errors.Is(err, runstate.ErrSessionRefused) {
		t.Errorf("Bind(another, s-host) = %v, want ErrSessionRefused", err)
	}
}
