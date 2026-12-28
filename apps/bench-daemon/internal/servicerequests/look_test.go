package servicerequests

import (
	"fmt"
	"os"
	"path/filepath"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/files"
)

// idleHandler is a Handler over a mailbox of its own that looks only when the
// test says so.
func idleHandler(t *testing.T) *Handler {
	t.Helper()

	root := t.TempDir()
	mailbox, err := files.OpenConfined(root)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = mailbox.Close() })
	return &Handler{options: Options{Mailbox: mailbox, Root: root, Log: func(string, ...any) {}}, logged: map[string]bool{}}
}

func putRequests(t *testing.T, h *Handler, session string, count int) {
	t.Helper()

	directory := h.servicesDirectory(session)
	if err := os.MkdirAll(directory, 0o700); err != nil {
		t.Fatal(err)
	}
	for i := range count {
		name := fmt.Sprintf("0190f0a0-0000-7000-8000-%012d.request.json", i)
		if err := os.WriteFile(filepath.Join(directory, name), []byte("{"), 0o600); err != nil {
			t.Fatal(err)
		}
	}
}

func waiting(t *testing.T, h *Handler, session string) int {
	t.Helper()

	requests, err := filepath.Glob(filepath.Join(h.servicesDirectory(session), "*"+requestSuffix))
	if err != nil {
		t.Fatal(err)
	}
	return len(requests)
}

func TestOneLookTakesAtMostTwentyRequestsAcrossSessions(t *testing.T) {
	h := idleHandler(t)
	putRequests(t, h, "a", 15)
	putRequests(t, h, "b", 15)

	h.look(t.Context())

	if a, b := waiting(t, h, "a"), waiting(t, h, "b"); a != 0 || b != 10 {
		t.Errorf("left %d and %d, want 0 and 10", a, b)
	}
	h.look(t.Context())
	if b := waiting(t, h, "b"); b != 0 {
		t.Errorf("left %d, want the next look to take the rest", b)
	}
}

func TestLooksTakeTurnsOverMoreSessionsThanOneHolds(t *testing.T) {
	h := idleHandler(t)
	for i := range 70 {
		putRequests(t, h, fmt.Sprintf("session-%02d", i), 0)
	}
	putRequests(t, h, "session-69", 1)

	h.look(t.Context())
	first := waiting(t, h, "session-69")
	h.look(t.Context())

	if first != 1 || waiting(t, h, "session-69") != 0 {
		t.Errorf("waiting = %d then %d, want the 70th folder reached by the second look", first, waiting(t, h, "session-69"))
	}
}
