package runscope_test

import (
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/runscope"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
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
		{"another session under a long s", `{"payload":{"sessionId":"own","\u017fessionId":"victim"}}`, false, false},
		{"another task under a Kelvin sign", `{"payload":{"sessionId":"own","taskId":"task-1","tas\u212aId":"task-2"}}`, false, false},
		{"two payloads in two cases", `{"payload":{"sessionId":"own"},"PAYLOAD":{"sessionId":"victim"}}`, false, false},
		{"the last of two names is another's", `{"payload":{"sessionId":"own","sessionId":"victim"}}`, false, false},
		{"the last of two names is its own", `{"payload":{"sessionId":"victim","sessionId":"own"}}`, true, true},
		{"its own task", `{"payload":{"sessionId":"own","taskId":"task-1"}}`, true, true},
		{"another task", `{"payload":{"sessionId":"own","taskId":"task-2"}}`, false, false},
		{"a null task", `{"payload":{"sessionId":"own","taskId":null}}`, false, false},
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

func TestAdmitsReadsAMessageOfManyNamesPromptly(t *testing.T) {
	var names strings.Builder
	for i := 0; names.Len() < 4<<20; i++ {
		fmt.Fprintf(&names, `"%x":0,`, i)
	}
	cases := []struct {
		name, last string
		want       bool
	}{
		{"distinct names", `"sessionId":"own"`, true},
		{"one name again in another case", `"sessionId":"own","A":0`, false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			message := []byte(`{"payload":{` + names.String() + tc.last + `}}`)
			began := time.Now()

			envelope, heartbeat := boxed.AdmitsEnvelope(message), boxed.AdmitsHeartbeat(message)

			if envelope != tc.want || heartbeat != tc.want {
				t.Errorf("AdmitsEnvelope, AdmitsHeartbeat of %d bytes = %t, %t; want %t", len(message), envelope, heartbeat, tc.want)
			}
			if took := time.Since(began); took > 10*time.Second {
				t.Errorf("reading %d bytes twice took %s, want a few seconds at most", len(message), took)
			}
		})
	}
}

func TestABoxedRunsAnswersMayOnlyWithdraw(t *testing.T) {
	cases := map[string]struct {
		envelope string
		want     bool
	}{
		"a withdrawal":             {`{"kind":"agent.answer","payload":{"sessionId":"own","outcome":"withdrawn"}}`, true},
		"an answer":                {`{"kind":"agent.answer","payload":{"sessionId":"own","outcome":"answered"}}`, false},
		"no outcome":               {`{"kind":"agent.answer","payload":{"sessionId":"own"}}`, false},
		"a kind named in capitals": {`{"Kind":"agent.question","kind":"agent.answer","payload":{"sessionId":"own","outcome":"answered"}}`, false},
	}
	for name, test := range cases {
		t.Run(name, func(t *testing.T) {
			if got := boxed.AdmitsEnvelope([]byte(test.envelope)); got != test.want {
				t.Errorf("AdmitsEnvelope(%s) = %t, want %t", test.envelope, got, test.want)
			}
		})
	}
}

func TestABoxedRunFilesNotesOnlyForItsMission(t *testing.T) {
	note := func(payload string) []byte {
		return []byte(`{"kind":"mission.decision","payload":{"sessionId":"own",` + payload + `}}`)
	}
	key, ok := standards.MissionScopeKeyOf("epic", "owner/repo#1", "owner/repo")
	if !ok {
		t.Fatal("no mission key")
	}
	assigned := boxed
	assigned.Mission = &key
	cases := map[string]struct {
		scope    runscope.Scope
		envelope []byte
		misfiled bool
	}{
		"its own":               {assigned, note(`"repository":"owner/repo","scope":{"kind":"epic","id":"owner/repo#1"}`), false},
		"another epic":          {assigned, note(`"repository":"owner/repo","scope":{"kind":"epic","id":"owner/repo#2"}`), true},
		"another repository":    {assigned, note(`"repository":"owner/other","scope":{"kind":"epic","id":"1"}`), true},
		"another kind":          {assigned, note(`"repository":"owner/repo","scope":{"kind":"initiative","id":"owner/repo#1"}`), true},
		"no scope":              {assigned, note(`"repository":"owner/repo"`), true},
		"a doubled scope":       {assigned, note(`"scope":{"kind":"epic","id":"1"},"Scope":{"kind":"epic","id":"2"}`), true},
		"no assigned mission":   {boxed, note(`"repository":"owner/repo","scope":{"kind":"epic","id":"owner/repo#1"}`), true},
		"a question":            {boxed, []byte(`{"kind":"agent.question","payload":{"sessionId":"own"}}`), false},
		"a report":              {boxed, []byte(`{"kind":"agent.report","payload":{"sessionId":"own","taskId":"task-1"}}`), false},
		"a run on this machine": {runscope.Scope{}, note(`"scope":{"kind":"epic","id":"owner/repo#2"}`), false},
	}
	for name, test := range cases {
		t.Run(name, func(t *testing.T) {
			if got := test.scope.MisfiledNote(test.envelope); got != test.misfiled {
				t.Errorf("MisfiledNote(%s) = %t, want %t", test.envelope, got, test.misfiled)
			}
		})
	}
}
