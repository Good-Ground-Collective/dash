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
		t.Fatal(err)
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

func TestMissionStatusRedactLocalPathsCleansTheAmbiguousCapture(t *testing.T) {
	var message MissionStatusV1
	data := readFile(t, "../fixtures/mission.status.v1/valid/flight-rules-ambiguous-clone.json")
	if err := json.Unmarshal(data, &message); err != nil {
		t.Fatal(err)
	}
	message.Payload.Status.Warnings = []string{"could not look for a clone: open /Users/a/x"}

	message.Payload.Status.RedactLocalPaths()

	encoded, err := json.Marshal(message)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(encoded), "/private/tmp") || strings.Contains(string(encoded), "/Users/a") {
		t.Errorf("a local path survived: %s", encoded)
	}
	want := "Good-Ground-Collective/dash has no single local clone: [local path], [local path]"
	if got := message.Payload.Status.AwaitingHuman[0].Reasons[0].Detail; got != want {
		t.Errorf("detail = %q, want %q", got, want)
	}
	if got := *message.Payload.Status.Repositories[0].Warning; got != want {
		t.Errorf("warning = %q, want %q", got, want)
	}
}
