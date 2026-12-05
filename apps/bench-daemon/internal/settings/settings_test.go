package settings_test

import (
	"errors"
	"os"
	"path/filepath"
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

func TestAutoUpdateReadsTheFlagWithoutPairing(t *testing.T) {
	file := settings.NewFile(t.TempDir())
	if got, err := file.AutoUpdate(); err != nil || got != nil {
		t.Fatalf("AutoUpdate() with no file = %v, %v, want nil", got, err)
	}
	if err := os.MkdirAll(filepath.Dir(file.Path()), 0o700); err != nil {
		t.Fatalf("create dir: %v", err)
	}
	if err := os.WriteFile(file.Path(), []byte(`{"autoUpdate": false}`), 0o600); err != nil {
		t.Fatalf("write config: %v", err)
	}

	got, err := file.AutoUpdate()

	if err != nil || got == nil || *got {
		t.Errorf("AutoUpdate() = %v, %v, want a false flag", got, err)
	}
}

func TestSaveKeepsTheAutoUpdateFlag(t *testing.T) {
	file := settings.NewFile(t.TempDir())
	off := false
	want := settings.Settings{APIURL: "https://dash.example.com", BenchID: "bench-7", AutoUpdate: &off}
	if err := file.Save(want); err != nil {
		t.Fatalf("Save failed: %v", err)
	}

	got, err := file.Load()
	if err != nil {
		t.Fatalf("Load() failed: %v", err)
	}

	if diff := cmp.Diff(want, got); diff != "" || !got.AutoUpdateOff() {
		t.Errorf("Load() mismatch (-want +got):\n%s", diff)
	}
}

func TestSaveReplacesTheFileAtomically(t *testing.T) {
	file := settings.NewFile(t.TempDir())
	if err := file.Save(settings.Settings{APIURL: "https://api.dash.doublel.studio", BenchID: "bench-7"}); err != nil {
		t.Fatalf("first Save() failed: %v", err)
	}
	if err := os.Chmod(file.Path(), 0o644); err != nil {
		t.Fatalf("Chmod(%q) failed: %v", file.Path(), err)
	}

	if err := file.Save(settings.Settings{APIURL: "https://dash.doublel.studio/mc", BenchID: "bench-7"}); err != nil {
		t.Fatalf("second Save() failed: %v", err)
	}

	info, err := os.Stat(file.Path())
	if err != nil {
		t.Fatalf("Stat(%q) failed: %v", file.Path(), err)
	}
	if got, want := info.Mode().Perm(), os.FileMode(0o600); got != want {
		t.Errorf("config file mode after replacing it = %v, want %v", got, want)
	}
	entries, err := os.ReadDir(filepath.Dir(file.Path()))
	if err != nil {
		t.Fatalf("ReadDir failed: %v", err)
	}
	if len(entries) != 1 {
		t.Errorf("config directory holds %d entries after Save, want only the config file", len(entries))
	}
}
