package standards

import (
	"encoding/json"
	"reflect"
	"strings"
	"testing"
)

func readRepositoryBasesFixture(t *testing.T) map[string]any {
	t.Helper()

	var message map[string]any
	data := readFile(t, "../fixtures/mission.status.v1/valid/flight-rules-repository-bases.json")
	if err := json.Unmarshal(data, &message); err != nil {
		t.Fatal(err)
	}

	return message
}

func goAheadOf(message map[string]any) map[string]any {
	status := message["payload"].(map[string]any)["status"].(map[string]any)

	return status["run"].(map[string]any)["goAhead"].(map[string]any)
}

func firstTicketOf(message map[string]any) map[string]any {
	status := message["payload"].(map[string]any)["status"].(map[string]any)
	first := status["startable"].([]any)[0].(map[string]any)

	return first["ticket"].(map[string]any)
}

func TestMissionStatusReencodingOmitsNullRepositoryAndKeepsBases(t *testing.T) {
	message := readRepositoryBasesFixture(t)
	if repository, present := firstTicketOf(message)["repository"]; !present || repository != nil {
		t.Fatalf("fixture repository = %v, want null", repository)
	}
	data, err := json.Marshal(message)
	if err != nil {
		t.Fatal(err)
	}

	var decoded MissionStatusV1
	if err := json.Unmarshal(data, &decoded); err != nil {
		t.Fatalf("rejected the fixture: %v", err)
	}
	encoded, err := json.Marshal(decoded)
	if err != nil {
		t.Fatal(err)
	}

	var got map[string]any
	if err := json.Unmarshal(encoded, &got); err != nil {
		t.Fatal(err)
	}
	if _, present := firstTicketOf(got)["repository"]; present {
		t.Error("a null repository was re-encoded; want the key omitted")
	}
	if bases, ok := goAheadOf(got)["bases"].(map[string]any); !ok || len(bases) != 2 {
		t.Errorf("bases = %v, want two entries", goAheadOf(got)["bases"])
	}
}

func TestMissionStatusKeepsRepositoryAndBases(t *testing.T) {
	message := readRepositoryBasesFixture(t)
	firstTicketOf(message)["repository"] = "good-ground-collective/dash"
	data, err := json.Marshal(message)
	if err != nil {
		t.Fatal(err)
	}

	var decoded MissionStatusV1
	if err := json.Unmarshal(data, &decoded); err != nil {
		t.Fatalf("rejected a valid message: %v", err)
	}
	encoded, err := json.Marshal(decoded)
	if err != nil {
		t.Fatal(err)
	}

	var got map[string]any
	if err := json.Unmarshal(encoded, &got); err != nil {
		t.Fatal(err)
	}
	if repository := firstTicketOf(got)["repository"]; repository != "good-ground-collective/dash" {
		t.Errorf("repository = %v, want good-ground-collective/dash", repository)
	}
	if got, want := goAheadOf(got)["bases"], goAheadOf(message)["bases"]; !reflect.DeepEqual(got, want) {
		t.Errorf("bases = %v, want %v", got, want)
	}
}

func TestMissionStatusRejectsRepositoryAndBasesOverTheirBounds(t *testing.T) {
	longName := strings.Repeat("r", 257)
	tooMany := map[string]any{}
	for i := range 51 {
		tooMany["o/r"+strings.Repeat("x", i)] = "main"
	}

	tests := []struct {
		name   string
		change func(message map[string]any)
	}{
		{"repository over 256 characters", func(m map[string]any) { firstTicketOf(m)["repository"] = longName }},
		{"more bases than the limit", func(m map[string]any) { goAheadOf(m)["bases"] = tooMany }},
		{"base key over 256 characters", func(m map[string]any) { goAheadOf(m)["bases"] = map[string]any{longName: "main"} }},
		{"empty base key", func(m map[string]any) { goAheadOf(m)["bases"] = map[string]any{"": "main"} }},
		{"base value over 256 characters", func(m map[string]any) { goAheadOf(m)["bases"] = map[string]any{"o/r": longName} }},
		{"empty base value", func(m map[string]any) { goAheadOf(m)["bases"] = map[string]any{"o/r": ""} }},
		{"null base value", func(m map[string]any) { goAheadOf(m)["bases"] = map[string]any{"o/r": nil} }},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			message := readRepositoryBasesFixture(t)
			test.change(message)
			data, err := json.Marshal(message)
			if err != nil {
				t.Fatal(err)
			}

			var decoded MissionStatusV1
			if err := json.Unmarshal(data, &decoded); err == nil {
				t.Fatal("accepted a message over a bound")
			}
		})
	}
}

func TestMissionStatusKeepsPlannedWave(t *testing.T) {
	var message MissionStatusV1
	if err := json.Unmarshal(readFile(t, "../fixtures/mission.status.v1/valid/planned-wave.json"), &message); err != nil {
		t.Fatalf("rejected the fixture: %v", err)
	}

	status := message.Payload.Status
	if len(status.Done) != 2 || len(status.Blocked) != 1 {
		t.Fatalf("done, blocked = %d, %d items, want 2, 1", len(status.Done), len(status.Blocked))
	}
	for _, test := range []struct {
		name string
		got  *int
		want int
	}{
		{name: "done[0]", got: status.Done[0].PlannedWave, want: 0},
		{name: "done[1]", got: status.Done[1].PlannedWave, want: 1},
		{name: "blocked[0]", got: status.Blocked[0].PlannedWave, want: 2},
	} {
		t.Run(test.name, func(t *testing.T) {
			if test.got == nil {
				t.Fatalf("plannedWave = nil, want %d", test.want)
			}
			if *test.got != test.want {
				t.Errorf("plannedWave = %d, want %d", *test.got, test.want)
			}
		})
	}
}
