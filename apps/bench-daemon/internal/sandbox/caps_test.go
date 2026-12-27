package sandbox_test

import (
	"strings"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/settings"
)

func TestCapsFromTheBenchSettings(t *testing.T) {
	cases := []struct {
		name    string
		set     settings.SandboxCaps
		want    sandbox.Caps
		refused string
	}{
		{"the defaults", settings.SandboxCaps{}, sandbox.Caps{CPUs: 4, MemoryBytes: 8 << 30, PIDs: 4096}, ""},
		{"the bench's own", settings.SandboxCaps{SandboxCPUs: new(1.5), SandboxMemoryBytes: new(int64(1 << 30)), SandboxPIDs: new(int64(256))},
			sandbox.Caps{CPUs: 1.5, MemoryBytes: 1 << 30, PIDs: 256}, ""},
		{"no CPUs", settings.SandboxCaps{SandboxCPUs: new(0.0)}, sandbox.Caps{}, "sandboxCpus"},
		{"negative CPUs", settings.SandboxCaps{SandboxCPUs: new(-1.0)}, sandbox.Caps{}, "sandboxCpus"},
		{"no memory", settings.SandboxCaps{SandboxMemoryBytes: new(int64(0))}, sandbox.Caps{}, "sandboxMemoryBytes"},
		{"memory in gigabytes", settings.SandboxCaps{SandboxMemoryBytes: new(int64(8))}, sandbox.Caps{}, "sandboxMemoryBytes"},
		{"negative processes", settings.SandboxCaps{SandboxPIDs: new(int64(-1))}, sandbox.Caps{}, "sandboxPids"},
		{"no processes", settings.SandboxCaps{SandboxPIDs: new(int64(0))}, sandbox.Caps{}, "sandboxPids"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got, err := sandbox.CapsFrom(tc.set)

			if got != tc.want || (err == nil) != (tc.refused == "") || (err != nil && !strings.Contains(err.Error(), tc.refused)) {
				t.Errorf("CapsFrom() = %+v, %v, want %+v refused %q", got, err, tc.want, tc.refused)
			}
		})
	}
}
