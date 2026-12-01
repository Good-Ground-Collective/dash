package heartbeats_test

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/heartbeats"
)

func TestReporterNameFollowsTheHooksPrecedence(t *testing.T) {
	configPath := filepath.Join(t.TempDir(), "hooks.json")
	if err := os.WriteFile(configPath, []byte(`{"reporterName":"from-file"}`), 0o600); err != nil {
		t.Fatal(err)
	}
	environment := func(values map[string]string) func(string) string {
		return func(name string) string { return values[name] }
	}

	tests := []struct {
		name       string
		getenv     func(string) string
		configPath string
		want       string
	}{
		{"the variable beats the file", environment(map[string]string{"DASH_REPORTER_NAME": "from-env"}), configPath, "from-env"},
		{"the file beats the fallback", environment(nil), configPath, "from-file"},
		{"no getenv reads the file", nil, configPath, "from-file"},
		{"no file and no variable falls back", environment(nil), filepath.Join(t.TempDir(), "missing.json"), "bench-7"},
		{"an invalid variable is passed over", environment(map[string]string{"DASH_REPORTER_NAME": "not valid!"}), configPath, "from-file"},
		{"the variable works with no file", environment(map[string]string{"DASH_REPORTER_NAME": "from-env"}), filepath.Join(t.TempDir(), "missing.json"), "from-env"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := heartbeats.ReporterName(tt.getenv, tt.configPath, "bench-7"); got != tt.want {
				t.Errorf("ReporterName() = %q, want %q", got, tt.want)
			}
		})
	}
}
