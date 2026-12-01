package selfupdate

import "testing"

func TestChecksumForIgnoresTheReleaseHeader(t *testing.T) {
	checksums := checksumsHeader("bench-daemon-v1.7.0") + "\n" +
		"aaaa  bench-daemon-darwin-arm64\n" +
		"bbbb  bench-daemon-linux-amd64\n"

	got, err := checksumFor(checksums, "bench-daemon-linux-amd64")

	if err != nil {
		t.Fatalf("checksumFor() error = %v", err)
	}
	if got != "bbbb" {
		t.Errorf("checksumFor() = %q, want %q", got, "bbbb")
	}
}

func TestCheckChecksumsHeader(t *testing.T) {
	tests := []struct {
		name      string
		checksums string
		wantErr   bool
	}{
		{name: "the release's own header", checksums: "# bench-daemon-v1.7.0\naaaa  x\n"},
		{name: "another release's header", checksums: "# bench-daemon-v1.6.0\naaaa  x\n", wantErr: true},
		{name: "no header", checksums: "aaaa  x\n", wantErr: true},
		{name: "empty", checksums: "", wantErr: true},
		{name: "header not first", checksums: "aaaa  x\n# bench-daemon-v1.7.0\n", wantErr: true},
		{name: "a longer version", checksums: "# bench-daemon-v1.7.01\n", wantErr: true},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			err := checkChecksumsHeader(test.checksums, "bench-daemon-v1.7.0")

			if (err != nil) != test.wantErr {
				t.Errorf("checkChecksumsHeader() error = %v, wantErr %v", err, test.wantErr)
			}
		})
	}
}
