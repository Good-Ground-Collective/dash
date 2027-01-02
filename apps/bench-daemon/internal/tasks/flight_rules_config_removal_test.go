package tasks

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"testing"
)

func leftoverFlightRulesConfig(t *testing.T, stateDir string) (folder string) {
	t.Helper()

	folder = filepath.Join(stateDir, "mission-config", "task-1-x")
	if err := os.MkdirAll(folder, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(folder, "flight-rules.local.md"), []byte("leftover"), 0o600); err != nil {
		t.Fatal(err)
	}
	return folder
}

func TestRemoveFlightRulesConfigsDeletesLeftoverConfigs(t *testing.T) {
	stateDir := t.TempDir()
	folder := leftoverFlightRulesConfig(t, stateDir)

	if err := removeFlightRulesConfigs(stateDir); err != nil {
		t.Fatalf("removeFlightRulesConfigs(%q) failed: %v", stateDir, err)
	}

	if _, err := os.Stat(folder); !errors.Is(err, fs.ErrNotExist) {
		t.Errorf("after removeFlightRulesConfigs(%q), Stat(%q) error = %v, want %v", stateDir, folder, err, fs.ErrNotExist)
	}
}

func TestRemoveFlightRulesConfigsIgnoresARelativeStateFolder(t *testing.T) {
	t.Chdir(t.TempDir())
	folder := leftoverFlightRulesConfig(t, "state")

	if err := removeFlightRulesConfigs("state"); err != nil {
		t.Fatalf("removeFlightRulesConfigs(%q) failed: %v", "state", err)
	}

	config := filepath.Join(folder, "flight-rules.local.md")
	if _, err := os.Stat(config); err != nil {
		t.Errorf("after removeFlightRulesConfigs(%q), Stat(%q) error = %v, want nil", "state", config, err)
	}
}
