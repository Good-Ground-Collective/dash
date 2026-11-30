package settings_test

import (
	"errors"
	"os"
	"strings"
	"testing"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/settings"
)

func TestSaveThenLoadRoundTrips(t *testing.T) {
	file := settings.NewFile(t.TempDir())
	want := settings.Settings{APIURL: "https://dash.example.com", BenchID: "bench-7"}

	if err := file.Save(want); err != nil {
		t.Fatalf("Save(%+v) failed: %v", want, err)
	}
	got, err := file.Load()
	if err != nil {
		t.Fatalf("Load() failed: %v", err)
	}

	if diff := cmp.Diff(want, got); diff != "" {
		t.Errorf("Load() mismatch (-want +got):\n%s", diff)
	}
	info, err := os.Stat(file.Path())
	if err != nil {
		t.Fatalf("Stat(%q) failed: %v", file.Path(), err)
	}
	if got, want := info.Mode().Perm(), os.FileMode(0o600); got != want {
		t.Errorf("config file mode = %v, want %v", got, want)
	}
}

func TestLoadWithoutAFileIsNotConfigured(t *testing.T) {
	_, err := settings.NewFile(t.TempDir()).Load()

	if !errors.Is(err, settings.ErrNotConfigured) {
		t.Errorf("Load() error = %v, want %v", err, settings.ErrNotConfigured)
	}
}

func TestSaveRejectsSettingsThatCannotWork(t *testing.T) {
	tests := []struct {
		name     string
		settings settings.Settings
	}{
		{"no scheme", settings.Settings{APIURL: "dash.example.com", BenchID: "bench-7"}},
		{"not http", settings.Settings{APIURL: "ftp://dash.example.com", BenchID: "bench-7"}},
		{"no bench id", settings.Settings{APIURL: "https://dash.example.com"}},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if err := settings.NewFile(t.TempDir()).Save(tt.settings); err == nil {
				t.Errorf("Save(%+v) succeeded, want an error", tt.settings)
			}
		})
	}
}

func TestRemoveDeletesTheFileAndToleratesItBeingGone(t *testing.T) {
	file := settings.NewFile(t.TempDir())
	if err := file.Save(settings.Settings{APIURL: "https://dash.example.com", BenchID: "bench-7"}); err != nil {
		t.Fatalf("Save() failed: %v", err)
	}

	for range 2 {
		if err := file.Remove(); err != nil {
			t.Fatalf("Remove() failed: %v", err)
		}
	}

	if _, err := file.Load(); !errors.Is(err, settings.ErrNotConfigured) {
		t.Errorf("Load() after Remove() error = %v, want %v", err, settings.ErrNotConfigured)
	}
}

func TestLoadNamesTheFileItCouldNotParse(t *testing.T) {
	file := settings.NewFile(t.TempDir())
	if err := file.Save(settings.Settings{APIURL: "https://dash.example.com", BenchID: "bench-7"}); err != nil {
		t.Fatalf("Save() failed: %v", err)
	}
	if err := os.WriteFile(file.Path(), []byte("{nope"), 0o600); err != nil {
		t.Fatalf("WriteFile() failed: %v", err)
	}

	_, err := file.Load()

	if err == nil || !strings.Contains(err.Error(), file.Path()) {
		t.Errorf("Load() error = %v, want one naming %s", err, file.Path())
	}
}
