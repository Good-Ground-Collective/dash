package main

import "testing"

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
