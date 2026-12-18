package standards

import (
	"encoding/json"
	"testing"
)

func TestMissionScopeKeyMatchesTheSharedCases(t *testing.T) {
	var cases []struct {
		Description string           `json:"description"`
		Kind        string           `json:"kind"`
		ID          string           `json:"id"`
		Repository  string           `json:"repository"`
		Key         *MissionScopeKey `json:"key"`
		FileName    *string          `json:"fileName"`
	}
	if err := json.Unmarshal(readFile(t, "../fixtures/mission-scope-keys/cases.json"), &cases); err != nil {
		t.Fatalf("decode the shared cases: %v", err)
	}
	if len(cases) == 0 {
		t.Fatal("no cases")
	}

	for _, test := range cases {
		t.Run(test.Description, func(t *testing.T) {
			key, ok := MissionScopeKeyOf(test.Kind, test.ID, test.Repository)
			if !ok {
				if test.Key != nil {
					t.Fatalf("MissionScopeKeyOf(%q, %q, %q) found no key, want %+v", test.Kind, test.ID, test.Repository, *test.Key)
				}

				return
			}
			if test.Key == nil {
				t.Fatalf("MissionScopeKeyOf(%q, %q, %q) = %+v, want no key", test.Kind, test.ID, test.Repository, key)
			}
			if key != *test.Key {
				t.Errorf("MissionScopeKeyOf(%q, %q, %q) = %+v, want %+v", test.Kind, test.ID, test.Repository, key, *test.Key)
			}
			if got := key.Name() + ".json"; got != *test.FileName {
				t.Errorf("Name() of %+v = %q, want %q", key, got, *test.FileName)
			}
		})
	}
}

func TestMissionScopeKeyOfRefusesAnUnknownKind(t *testing.T) {
	for _, kind := range []string{"", "Epic", "INITIATIVE", "project"} {
		t.Run(kind, func(t *testing.T) {
			if key, ok := MissionScopeKeyOf(kind, "12", "acme/api"); ok {
				t.Errorf("MissionScopeKeyOf(%q, \"12\", \"acme/api\") = %+v, want no key", kind, key)
			}
		})
	}
}
