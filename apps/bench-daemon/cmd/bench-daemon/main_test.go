package main

import "testing"

func TestOnlyServiceManagementAdoptsTheSudoUsersHome(t *testing.T) {
	tests := []struct {
		args []string
		want bool
	}{
		{[]string{"install"}, true},
		{[]string{"install", "--headless"}, true},
		{[]string{"uninstall"}, true},
		{[]string{"status"}, true},
		{[]string{"pair", "--api-url", "https://dash.example.com"}, false},
		{[]string{"run"}, false},
		{[]string{"unpair"}, false},
		{[]string{"update"}, false},
		{nil, false},
	}
	for _, test := range tests {
		if got := managesService(test.args); got != test.want {
			t.Errorf("managesService(%q) = %v, want %v", test.args, got, test.want)
		}
	}
}
