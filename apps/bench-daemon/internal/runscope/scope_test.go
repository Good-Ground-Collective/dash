package runscope_test

import (
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/runscope"
)

var boxed = runscope.Scope{Boxed: true, TaskID: "task-1", Sessions: []string{"own"}}

func TestAdmitsReadsNamesAsMissionControlDoes(t *testing.T) {
	cases := []struct {
		name, message       string
		envelope, heartbeat bool
	}{
		{"its own session", `{"payload":{"sessionId":"own"}}`, true, true},
		{"another session", `{"payload":{"sessionId":"victim"}}`, false, false},
		{"no session", `{"payload":{}}`, false, false},
		{"no payload", `{"sessionId":"own"}`, false, false},
		{"a session that is not text", `{"payload":{"sessionId":["own"]}}`, false, false},
		{"a null session", `{"payload":{"sessionId":null}}`, false, false},
		{"a name in another case only", `{"payload":{"SessionId":"own"}}`, false, false},
		{"a payload in another case only", `{"Payload":{"sessionId":"own"}}`, false, false},
		{"another case after the exact name", `{"payload":{"sessionId":"victim","SessionId":"own"}}`, false, false},
		{"another case before the exact name", `{"payload":{"SessionId":"victim","sessionId":"own"}}`, false, false},
		{"two payloads in two cases", `{"payload":{"sessionId":"own"},"PAYLOAD":{"sessionId":"victim"}}`, false, false},
		{"the last of two names is another's", `{"payload":{"sessionId":"own","sessionId":"victim"}}`, false, false},
		{"the last of two names is its own", `{"payload":{"sessionId":"victim","sessionId":"own"}}`, true, true},
		{"its own task", `{"payload":{"sessionId":"own","taskId":"task-1"}}`, true, true},
		{"another task", `{"payload":{"sessionId":"own","taskId":"task-2"}}`, true, false},
		{"a null task", `{"payload":{"sessionId":"own","taskId":null}}`, true, false},
		{"not an object", `["own"]`, false, false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := boxed.AdmitsEnvelope([]byte(tc.message)); got != tc.envelope {
				t.Errorf("AdmitsEnvelope(%s) = %t, want %t", tc.message, got, tc.envelope)
			}
			if got := boxed.AdmitsHeartbeat([]byte(tc.message)); got != tc.heartbeat {
				t.Errorf("AdmitsHeartbeat(%s) = %t, want %t", tc.message, got, tc.heartbeat)
			}
			if host := (runscope.Scope{}); !host.AdmitsEnvelope([]byte(tc.message)) || !host.AdmitsHeartbeat([]byte(tc.message)) {
				t.Errorf("a run on the host refused %s, want everything taken", tc.message)
			}
		})
	}
}
