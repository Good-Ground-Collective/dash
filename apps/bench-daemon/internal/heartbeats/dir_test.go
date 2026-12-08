package heartbeats_test

import (
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/heartbeats"
)

func TestResolveConfigDirAndHooksConfigPath(t *testing.T) {
	cases := map[string]struct {
		xdg      string
		wantDir  string
		wantHook string
	}{
		"no XDG_CONFIG_HOME":        {wantDir: "/home/me/.config/dash", wantHook: "/home/me/.config/dash/hooks.json"},
		"an absolute one":           {xdg: "/etc/cfg", wantDir: "/etc/cfg/dash", wantHook: "/etc/cfg/dash/hooks.json"},
		"a relative one is ignored": {xdg: "cfg", wantDir: "/home/me/.config/dash", wantHook: "/home/me/.config/dash/hooks.json"},
	}
	for name, tc := range cases {
		t.Run(name, func(t *testing.T) {
			getenv := func(key string) string {
				if key == "XDG_CONFIG_HOME" {
					return tc.xdg
				}
				return ""
			}
			if got := heartbeats.ResolveConfigDir(getenv, "/home/me"); got != tc.wantDir {
				t.Errorf("ResolveConfigDir(XDG_CONFIG_HOME=%q) = %q, want %q", tc.xdg, got, tc.wantDir)
			}
			if got := heartbeats.ResolveHooksConfigPath(getenv, "/home/me"); got != tc.wantHook {
				t.Errorf("ResolveHooksConfigPath(XDG_CONFIG_HOME=%q) = %q, want %q", tc.xdg, got, tc.wantHook)
			}
		})
	}
}
