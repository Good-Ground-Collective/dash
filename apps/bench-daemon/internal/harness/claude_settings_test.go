package harness_test

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"unicode/utf8"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/harness"
)

func TestClaudeSettingsBlockWhatCanReplaceTheToken(t *testing.T) {
	cases := []struct {
		name      string
		content   string
		want      []string
		wantBlock bool
	}{
		{name: "no settings of either kind", content: `{"model":"m"}`},
		{name: "empty ones", content: `{"apiKeyHelper":"","env":{}}`},
		{name: "null ones", content: `{"apiKeyHelper":null,"env":null}`},
		{name: "an API key helper", content: `{"apiKeyHelper":"/bin/secret-value"}`, want: []string{"apiKeyHelper", "Remove it from "}, wantBlock: true},
		{name: "an env block", content: `{"env":{"ANTHROPIC_BASE_URL":"secret-value"}}`, want: []string{"env"}, wantBlock: true},
		{name: "both", content: `{"env":{"A":"secret-value"},"apiKeyHelper":"secret-value"}`, want: []string{"apiKeyHelper and env", "Remove them from "}, wantBlock: true},
		{name: "a helper of another type", content: `{"apiKeyHelper":["secret-value"]}`, want: []string{"apiKeyHelper"}, wantBlock: true},
		{name: "an env of another type", content: `{"env":"secret-value"}`, want: []string{"env"}, wantBlock: true},
		{name: "an empty array for env", content: `{"env":[]}`, want: []string{"env"}, wantBlock: true},
		{name: "not JSON", content: `{"apiKeyHelper": secret-value`, want: []string{"cannot be read"}, wantBlock: true},
		{name: "an array", content: `["secret-value"]`, want: []string{"cannot be read"}, wantBlock: true},
		{name: "null", content: `null`, want: []string{"cannot be read"}, wantBlock: true},
		{name: "an empty file", content: ``, want: []string{"cannot be read"}, wantBlock: true},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			dir := t.TempDir()
			path := filepath.Join(dir, "settings.json")
			if err := os.WriteFile(path, []byte(tc.content), 0o600); err != nil {
				t.Fatal(err)
			}

			reason, blocked := harness.ClaudeSettings{ConfigDir: dir}.Blocker(t.Context())

			if blocked != tc.wantBlock {
				t.Fatalf("Blocker() for %s = %q, %v; want blocked %v", tc.content, reason, blocked, tc.wantBlock)
			}
			if !blocked {
				if reason != "" {
					t.Errorf("Blocker() for %s reason = %q, want none", tc.content, reason)
				}
				return
			}
			for _, want := range append(tc.want, path) {
				if !strings.Contains(reason, want) {
					t.Errorf("Blocker() for %s = %q, want it to name %q", tc.content, reason, want)
				}
			}
			if strings.Contains(reason, "secret-value") || strings.Contains(reason, "invalid character") {
				t.Errorf("Blocker() for %s = %q, want nothing of the content", tc.content, reason)
			}
		})
	}
}

func TestClaudeSettingsFindTheFileUnderHomeWithoutAConfigDir(t *testing.T) {
	home := t.TempDir()
	settings := harness.ClaudeSettings{Home: home}
	if reason, blocked := settings.Blocker(t.Context()); blocked {
		t.Fatalf("Blocker() with no settings file = %q, want nothing blocked", reason)
	}
	path := filepath.Join(home, ".claude", "settings.json")
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(`{"apiKeyHelper":"helper"}`), 0o600); err != nil {
		t.Fatal(err)
	}

	reason, blocked := settings.Blocker(t.Context())

	if !blocked || !strings.Contains(reason, path) {
		t.Errorf("Blocker() = %q, %v; want it blocked by %s", reason, blocked, path)
	}
}

func TestClaudeSettingsBlockWhatTheyCannotCheck(t *testing.T) {
	folderInPlace := t.TempDir()
	if err := os.Mkdir(filepath.Join(folderInPlace, "settings.json"), 0o700); err != nil {
		t.Fatal(err)
	}
	unreadable := t.TempDir()
	if err := os.WriteFile(filepath.Join(unreadable, "settings.json"), []byte(`{}`), 0o000); err != nil {
		t.Fatal(err)
	}

	cases := []struct {
		name     string
		settings harness.ClaudeSettings
		skip     bool
	}{
		{name: "a relative config folder", settings: harness.ClaudeSettings{ConfigDir: "claude", Home: t.TempDir()}},
		{name: "no home", settings: harness.ClaudeSettings{}},
		{name: "a folder where the file belongs", settings: harness.ClaudeSettings{ConfigDir: folderInPlace}},
		{name: "a file the daemon may not read", settings: harness.ClaudeSettings{ConfigDir: unreadable}, skip: os.Geteuid() == 0},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if tc.skip {
				t.Skip("root reads any file")
			}
			if reason, blocked := tc.settings.Blocker(t.Context()); !blocked || reason == "" {
				t.Errorf("Blocker() = %q, %v; want blocked with a reason", reason, blocked)
			}
		})
	}
}

func TestClaudeSettingsReasonFitsBenchInfo(t *testing.T) {
	dir := t.TempDir()
	for range 4 {
		dir = filepath.Join(dir, strings.Repeat("d", 200))
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Skipf("no path that long here: %v", err)
	}
	if err := os.WriteFile(filepath.Join(dir, "settings.json"), []byte(`{"apiKeyHelper":"h","env":{"A":"b"}}`), 0o600); err != nil {
		t.Fatal(err)
	}

	reason, blocked := harness.ClaudeSettings{ConfigDir: dir}.Blocker(t.Context())

	if got := utf8.RuneCountInString(reason); !blocked || got > 500 || !strings.HasSuffix(reason, "settings.json") {
		t.Errorf("Blocker() = %q (%d runes), %v; want a reason of at most 500 runes that ends with the file", reason, got, blocked)
	}
}
