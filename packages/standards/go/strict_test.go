package standards

import (
	"strings"
	"testing"
)

const strictnessFixture = `{
  "properties": {
    "name": {"minLength": 2, "maxLength": 4, "pattern": "^[a-z]+$"},
    "note": {"nullable": true, "maxLength": 3},
    "tags": {"minItems": 1, "maxItems": 2, "items": {"maxLength": 3}},
    "groups": {"items": {"maxItems": 2, "items": {}}},
    "child": {"properties": {"id": {"minLength": 1}}}
  }
}`

func TestCheckStrict(t *testing.T) {
	tests := []struct {
		name    string
		message string
		wantErr string
	}{
		{name: "valid", message: `{"name":"abc","note":null,"tags":["a"],"groups":[["x","y"]],"child":{"id":"1"}}`},
		{name: "unknown fields are ignored", message: `{"other":null}`},
		{name: "null for a non-nullable property", message: `{"name":null}`, wantErr: "field message.name: must not be null"},
		{name: "null message", message: `null`, wantErr: "field message: must not be null"},
		{name: "null child", message: `{"child":null}`, wantErr: "field message.child: must not be null"},
		{name: "null array entry", message: `{"tags":["a",null]}`, wantErr: "field message.tags[1]: must not be null"},
		{name: "null array", message: `{"tags":null}`, wantErr: "field message.tags: must not be null"},
		{name: "string item too long", message: `{"tags":["abcd"]}`, wantErr: "field message.tags[0] length: must be <= 3"},
		{name: "too few items", message: `{"tags":[]}`, wantErr: "field message.tags length: must be >= 1"},
		{name: "too many items", message: `{"tags":["a","b","c"]}`, wantErr: "field message.tags length: must be <= 2"},
		{name: "inner array is held to its own bound", message: `{"groups":[["x","y","z"]]}`, wantErr: "field message.groups[0] length: must be <= 2"},
		{name: "nullable string over its bound", message: `{"note":"abcd"}`, wantErr: "field message.note length: must be <= 3"},
		{name: "string too short", message: `{"name":"a"}`, wantErr: "field message.name length: must be >= 2"},
		{name: "string breaks its pattern", message: `{"name":"AB"}`, wantErr: "field message.name pattern match"},
		{name: "length counts code points", message: `{"name":"ab","note":"éèà"}`},
	}

	load := func() (*strictness, error) { return loadStrictness(strictnessFixture) }

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			err := checkStrict(load, []byte(test.message))
			switch {
			case test.wantErr == "" && err != nil:
				t.Fatalf("checkStrict(%s) = %v, want nil", test.message, err)
			case test.wantErr != "" && (err == nil || !strings.Contains(err.Error(), test.wantErr)):
				t.Fatalf("checkStrict(%s) = %v, want an error containing %q", test.message, err, test.wantErr)
			}
		})
	}
}

func TestLoadStrictnessRejectsBadPattern(t *testing.T) {
	if _, err := loadStrictness(`{"pattern":"("}`); err == nil {
		t.Fatal("loadStrictness accepted a pattern that does not compile")
	}
}
