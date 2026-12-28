package servicerequests

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/runscope"
)

const foreignSaid = "leaving the requests for services in a folder that is not of one of the run's sessions"

// scopedHandler is an idleHandler whose run has the scope that is set, and what
// it logged.
func scopedHandler(t *testing.T, scope *runscope.Scope, broken *error) (*Handler, *[]string) {
	t.Helper()

	h, logged := idleHandler(t), &[]string{}
	h.options.Log = func(format string, args ...any) { *logged = append(*logged, fmt.Sprintf(format, args...)) }
	h.options.Scope = func() (runscope.Scope, error) { return *scope, *broken }
	return h, logged
}

func replies(t *testing.T, h *Handler, session string) int {
	t.Helper()

	found, err := filepath.Glob(filepath.Join(h.servicesDirectory(session), "*"+replySuffix))
	if err != nil {
		t.Fatal(err)
	}
	return len(found)
}

func TestABoxedRunsForeignRequestsAreLeftAloneAndSaidOnce(t *testing.T) {
	var broken error
	h, logged := scopedHandler(t, &runscope.Scope{Boxed: true, Sessions: []string{"own"}}, &broken)
	putRequests(t, h, "forged\nname", 1)
	putRequests(t, h, "victim", 1)

	for range 3 {
		putRequests(t, h, "own", 1)
		h.look(t.Context())
		if left := waiting(t, h, "own"); left != 0 {
			t.Errorf("left %d of the run's own requests, want none", left)
		}
	}

	for _, foreign := range []string{"forged\nname", "victim"} {
		if left, answered := waiting(t, h, foreign), replies(t, h, foreign); left != 1 || answered != 0 {
			t.Errorf("%q has %d requests and %d replies, want its request left unanswered", foreign, left, answered)
		}
	}
	want := []string{foreignSaid, "refused a request for a service: invalid-request"}
	if diff := cmp.Diff(want, *logged); diff != "" {
		t.Errorf("log (-want +got):\n%s", diff)
	}
}

func TestRequestsWaitUntilTheRunsSessionsAreKnown(t *testing.T) {
	cases := []struct {
		name   string
		scope  runscope.Scope
		broken error
		said   int
	}{
		{"no session is bound yet", runscope.Scope{Boxed: true}, nil, 0},
		{"the scope cannot be read", runscope.Scope{}, errors.New("unreadable"), 1},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			scope, broken := tc.scope, tc.broken
			h, logged := scopedHandler(t, &scope, &broken)
			putRequests(t, h, "own", 1)
			putRequests(t, h, "victim", 1)

			h.look(t.Context())
			h.look(t.Context())

			if own, victim := waiting(t, h, "own"), waiting(t, h, "victim"); own != 1 || victim != 1 {
				t.Errorf("left %d and %d, want both requests to wait", own, victim)
			}
			if len(*logged) != tc.said || strings.Contains(strings.Join(*logged, "\n"), foreignSaid) {
				t.Errorf("log = %q, want %d lines and no refusal", *logged, tc.said)
			}

			scope, broken = runscope.Scope{Boxed: true, Sessions: []string{"own"}}, nil
			h.look(t.Context())

			if left, answered := waiting(t, h, "own"), replies(t, h, "own"); left != 0 || answered != 1 {
				t.Errorf("own has %d requests and %d replies, want it answered", left, answered)
			}
			if left := waiting(t, h, "victim"); left != 1 {
				t.Errorf("victim has %d requests, want its request left", left)
			}
		})
	}
}

func TestForeignFoldersDoNotDelayTheRunsOwn(t *testing.T) {
	var broken error
	h, logged := scopedHandler(t, &runscope.Scope{Boxed: true, Sessions: []string{"own"}}, &broken)
	for i := range 2 * maxSessionsPerLook {
		if err := os.MkdirAll(filepath.Join(h.options.Root, fmt.Sprintf("a-%03d", i), "outbox"), 0o700); err != nil {
			t.Fatal(err)
		}
	}
	putRequests(t, h, "b", maxRequestsPerLook)
	putRequests(t, h, "own", 1)

	h.look(t.Context())

	if left := waiting(t, h, "own"); left != 0 {
		t.Errorf("left %d, want the run's own request taken by the first look", left)
	}
	if strings.Contains(strings.Join(*logged, "\n"), foreignSaid) {
		t.Errorf("log = %q, want nothing said of folders without services", *logged)
	}

	h.look(t.Context())
	h.look(t.Context())

	if got := strings.Count(strings.Join(*logged, "\n"), foreignSaid); got != 1 {
		t.Errorf("log = %q, want the foreign services folder found by a later look and said once", *logged)
	}
}

func TestARunThatIsNotBoxedIsServedInEveryFolder(t *testing.T) {
	var broken error
	h, logged := scopedHandler(t, &runscope.Scope{Sessions: []string{"own"}}, &broken)
	putRequests(t, h, "own", 1)
	putRequests(t, h, "other", 1)

	h.look(t.Context())

	if own, other := replies(t, h, "own"), replies(t, h, "other"); own != 1 || other != 1 {
		t.Errorf("replies = %d and %d, want both answered", own, other)
	}
	if strings.Contains(strings.Join(*logged, "\n"), foreignSaid) {
		t.Errorf("log = %q, want no refusal", *logged)
	}
}
