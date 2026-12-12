package standards

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestRedactLocalPathsMatchesTheSharedCases(t *testing.T) {
	var cases []struct {
		Name     string `json:"name"`
		Input    string `json:"input"`
		Expected string `json:"expected"`
	}
	if err := json.Unmarshal(readFile(t, "../fixtures/local-paths/cases.json"), &cases); err != nil {
		t.Fatalf("decode the shared cases: %v", err)
	}
	if len(cases) == 0 {
		t.Fatal("no cases")
	}

	for _, test := range cases {
		t.Run(test.Name, func(t *testing.T) {
			if got := RedactLocalPaths(test.Input); got != test.Expected {
				t.Errorf("RedactLocalPaths(%q) = %q, want %q", test.Input, got, test.Expected)
			}
		})
	}
}

func TestRedactStatusLocalPathsCleansTheAmbiguousCapture(t *testing.T) {
	var message MissionStatusV1
	data := readFile(t, "../fixtures/mission.status.v1/valid/flight-rules-ambiguous-clone.json")
	if err := json.Unmarshal(data, &message); err != nil {
		t.Fatalf("decode the ambiguous clone capture: %v", err)
	}
	message.Payload.Status.Warnings = []string{"could not look for a clone: open /Users/a/x"}

	RedactStatusLocalPaths(&message.Payload.Status)

	encoded, err := json.Marshal(message)
	if err != nil {
		t.Fatalf("encode the redacted message: %v", err)
	}
	if strings.Contains(string(encoded), "/private/tmp") || strings.Contains(string(encoded), "/Users/a") {
		t.Errorf("a local path survived: %s", encoded)
	}
	status := message.Payload.Status
	if len(status.AwaitingHuman) == 0 {
		t.Fatalf("awaiting human is empty")
	}
	if len(status.AwaitingHuman[0].Reasons) == 0 {
		t.Fatalf("the first awaiting human item has no reasons")
	}
	if len(status.Repositories) == 0 {
		t.Fatalf("repositories is empty")
	}
	if status.Repositories[0].Warning == nil {
		t.Fatalf("the first repository has no warning")
	}
	want := "Good-Ground-Collective/dash has no single local clone: [local path], [local path]"
	if got := message.Payload.Status.AwaitingHuman[0].Reasons[0].Detail; got != want {
		t.Errorf("detail = %q, want %q", got, want)
	}
	if got := *message.Payload.Status.Repositories[0].Warning; got != want {
		t.Errorf("warning = %q, want %q", got, want)
	}
}

func TestRedactStatusLocalPathsCleansSettleReasonsAndJustifications(t *testing.T) {
	var message MissionStatusV1
	data := readFile(t, "../fixtures/mission.status.v1/valid/flight-rules-initiative-settled.json")
	if err := json.Unmarshal(data, &message); err != nil {
		t.Fatalf("decode the settled capture: %v", err)
	}
	status := &message.Payload.Status
	if status.Run == nil || len(status.Run.Settled) == 0 {
		t.Fatal("the capture has no settled items")
	}
	status.Run.Settled[0].Reason = "gave up on /Users/a/Client Work/api"
	justification := "shares ~/Developer/api"
	status.CrossEpicEdges = []MissionStatusV1PayloadStatusCrossEpicEdgesElem{
		{Justification: &justification},
		{},
	}

	RedactStatusLocalPaths(status)

	if got := status.Run.Settled[0].Reason; got != "gave up on [local path]" {
		t.Errorf("settle reason = %q, want a redacted path", got)
	}
	if got := *status.CrossEpicEdges[0].Justification; got != "shares [local path]" {
		t.Errorf("justification = %q, want a redacted path", got)
	}
	if status.CrossEpicEdges[1].Justification != nil {
		t.Errorf("a null justification became %q", *status.CrossEpicEdges[1].Justification)
	}
}
