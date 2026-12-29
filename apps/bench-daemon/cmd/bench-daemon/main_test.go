package main

import (
	"io"
	"os"
	"path/filepath"
	"testing"
)

func TestTheBenchValueOnceReadStaysWhateverBecomesOfItsFile(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "bench-id")
	if err := os.WriteFile(path, []byte("damaged"), 0o600); err != nil {
		t.Fatal(err)
	}
	value := benchValue(dir, io.Discard)
	if got := value(); got != "" {
		t.Fatalf("value of a damaged file = %q, want none", got)
	}
	if err := os.Remove(path); err != nil {
		t.Fatal(err)
	}
	first := value()

	if err := os.WriteFile(path, []byte("damaged"), 0o600); err != nil {
		t.Fatal(err)
	}

	if got := value(); first == "" || got != first {
		t.Errorf("value = %q and then %q, want the same one", first, got)
	}
}

func TestOnlyServiceManagementOnMacOSAdoptsTheSudoUsersHome(t *testing.T) {
	tests := []struct {
		goos string
		args []string
		want bool
	}{
		{"darwin", []string{"install"}, true},
		{"darwin", []string{"install", "--headless"}, true},
		{"darwin", []string{"uninstall"}, true},
		{"darwin", []string{"status"}, true},
		{"darwin", []string{"pair", "--api-url", "https://dash.example.com"}, false},
		{"darwin", []string{"run"}, false},
		{"darwin", []string{"unpair"}, false},
		{"darwin", []string{"update"}, false},
		{"darwin", nil, false},
		{"linux", []string{"install"}, false},
		{"linux", []string{"uninstall"}, false},
		{"linux", []string{"status"}, false},
		{"linux", []string{"pair", "--api-url", "https://dash.example.com"}, false},
		{"linux", []string{"run"}, false},
	}
	for _, test := range tests {
		if got := managesService(test.goos, test.args); got != test.want {
			t.Errorf("managesService(%q, %q) = %v, want %v", test.goos, test.args, got, test.want)
		}
	}
}
