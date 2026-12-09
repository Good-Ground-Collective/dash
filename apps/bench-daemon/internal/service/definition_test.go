package service_test

import (
	"errors"
	"fmt"
	"os"
	"strings"
	"testing"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/service"
)

func TestRenderMatchesTheFixture(t *testing.T) {
	tests := []struct {
		name       string
		definition service.Definition
		fixture    string
	}{
		{
			name: "launchd",
			definition: service.Launchd{Environment: service.Environment{
				Executable: "/Users/bench & co/.local/bin/bench-daemon",
				Home:       "/Users/bench & co",
				UID:        "501",
			}},
			fixture: "testdata/launchd.plist",
		},
		{
			name: "launchd daemon",
			definition: service.LaunchDaemon{Environment: service.Environment{
				Executable: "/Users/bench & co/.local/bin/bench-daemon",
				Home:       "/Users/bench & co",
				Username:   "bench",
				UID:        "501",
			}},
			fixture: "testdata/launchdaemon.plist",
		},
		{
			name: "systemd",
			definition: service.Systemd{Environment: service.Environment{
				Executable: "/home/bench co/.local/bin/bench-daemon",
				ConfigDir:  "/home/bench co/.config",
				Username:   "bench",
			}},
			fixture: "testdata/systemd.service",
		},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			want, err := os.ReadFile(test.fixture)
			if err != nil {
				t.Fatalf("read fixture: %v", err)
			}

			got, err := test.definition.Render()
			if err != nil {
				t.Fatalf("Render() failed: %v", err)
			}

			if diff := cmp.Diff(string(want), string(got)); diff != "" {
				t.Errorf("Render() differs from %s (-want +got):\n%s", test.fixture, diff)
			}
		})
	}
}

func TestSystemdQuotesExecutablePathsSystemdWouldExpand(t *testing.T) {
	definition := service.Systemd{Environment: service.Environment{Executable: `/opt/50%/$bin/"x"`}}

	got, err := definition.Render()
	if err != nil {
		t.Fatalf("Render() failed: %v", err)
	}

	want := `ExecStart="/opt/50%%/$$bin/\"x\"" run`
	if !strings.Contains(string(got), want) {
		t.Errorf("Render() = %q, want it to contain %q", got, want)
	}
}

func TestForPicksTheServiceManagerOfTheOS(t *testing.T) {
	tests := []struct {
		goos    string
		want    string
		wantErr error
	}{
		{goos: "darwin", want: "service.Launchd"},
		{goos: "linux", want: "service.Systemd"},
		{goos: "windows", wantErr: service.ErrUnsupportedOS},
	}
	for _, test := range tests {
		t.Run(test.goos, func(t *testing.T) {
			got, err := service.For(test.goos, service.Environment{})

			if !errors.Is(err, test.wantErr) {
				t.Fatalf("For(%q) error = %v, want %v", test.goos, err, test.wantErr)
			}
			if test.wantErr != nil {
				return
			}
			if gotType := fmt.Sprintf("%T", got); gotType != test.want {
				t.Errorf("For(%q) = %s, want %s", test.goos, gotType, test.want)
			}
		})
	}
}
