package dashtest_test

import (
	"encoding/json"
	"testing"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dashtest"
)

const (
	benchKey = "dash_bench_ONE"
	agentKey = "dash_live_TWO"
)

func heartbeatLine() []json.RawMessage {
	return []json.RawMessage{json.RawMessage(`{"payload":{"sessionId":"s1","seq":0}}`)}
}

func TestServerStoresTheSameHeartbeatOncePerKey(t *testing.T) {
	server := dashtest.New(t, dashtest.Options{APIKey: benchKey, OtherAPIKeys: []string{agentKey}})
	client, err := dash.New(server.URL, nil)
	if err != nil {
		t.Fatal(err)
	}

	for _, key := range []string{benchKey, agentKey} {
		if _, err := client.SendHeartbeats(t.Context(), "seth-laptop", key, heartbeatLine()); err != nil {
			t.Fatalf("SendHeartbeats(%s) failed: %v", key, err)
		}
	}

	want := []dashtest.ReceivedHeartbeat{{SessionID: "s1", Seq: 0}, {SessionID: "s1", Seq: 0}}
	if diff := cmp.Diff(want, server.Heartbeats()); diff != "" {
		t.Errorf("stored heartbeats differ, want one row per key (-want +got):\n%s", diff)
	}
}

func TestServerAnswersDuplicateForTheSameKeySendingAgain(t *testing.T) {
	server := dashtest.New(t, dashtest.Options{APIKey: benchKey})
	client, err := dash.New(server.URL, nil)
	if err != nil {
		t.Fatal(err)
	}

	for range 2 {
		if _, err := client.SendHeartbeats(t.Context(), "seth-laptop", benchKey, heartbeatLine()); err != nil {
			t.Fatalf("SendHeartbeats() failed: %v", err)
		}
	}

	if got := len(server.Heartbeats()); got != 1 {
		t.Errorf("stored %d heartbeats, want the repeat stored once", got)
	}
	if got := server.Deliveries(); got != 2 {
		t.Errorf("received %d heartbeats, want both deliveries counted", got)
	}
}
