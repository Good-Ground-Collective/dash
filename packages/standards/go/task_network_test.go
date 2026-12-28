package standards

import "testing"

func TestAllowsLocalNetwork(t *testing.T) {
	tests := []struct {
		name    string
		network *string
		want    bool
	}{
		{name: "absent", network: nil, want: false},
		{name: "internet", network: new("internet"), want: false},
		{name: "local", network: new("local"), want: true},
		{name: "unknown value", network: new("wireguard"), want: false},
		{name: "another case", network: new("Local"), want: false},
		{name: "padded", network: new("local "), want: false},
		{name: "empty", network: new(""), want: false},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			if got := AllowsLocalNetwork(test.network); got != test.want {
				t.Errorf("AllowsLocalNetwork(%s) = %t, want %t", test.name, got, test.want)
			}
		})
	}
}
