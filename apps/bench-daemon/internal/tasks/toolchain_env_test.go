package tasks_test

import (
	"errors"
	"os"
	"path/filepath"
	"testing"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/toolchain"
)

func program(t *testing.T, dir, name string) string {
	t.Helper()

	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(dir, name)
	if err := os.WriteFile(path, []byte("#!/bin/sh\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	return path
}

func locateIn(found map[string]string) func(string) (string, error) {
	return func(name string) (string, error) {
		if path, ok := found[name]; ok {
			return path, nil
		}
		return "", errors.New("not on the PATH")
	}
}

func TestToolchainEnvUsesTheRecordedPaths(t *testing.T) {
	base := t.TempDir()
	node := program(t, filepath.Join(base, "nvm"), "node")
	claude := program(t, filepath.Join(base, "npm"), "claude")
	git := program(t, filepath.Join(base, "nvm"), "git")
	store := toolchain.NewStore(filepath.Join(base, "config"))
	record := toolchain.Record{Tasks: true, Node: toolchain.Tool{Path: node}, Claude: toolchain.Tool{Path: claude}, Git: toolchain.Tool{Path: git}}
	if err := store.Save(record); err != nil {
		t.Fatal(err)
	}
	env := tasks.ToolchainEnv{Store: store, Locate: locateIn(nil), AgenticStateDir: "/state/agentic", DashStateDir: "/state/dash"}

	got, err := env.Environment(t.Context())
	if err != nil {
		t.Fatalf("Environment() failed: %v", err)
	}

	want := tasks.Environment{
		ClaudePath:      claude,
		ToolDirs:        []string{filepath.Join(base, "nvm"), filepath.Join(base, "npm")},
		AgenticStateDir: "/state/agentic",
		DashStateDir:    "/state/dash",
	}
	if diff := cmp.Diff(want, got); diff != "" {
		t.Errorf("Environment() differs (-want +got):\n%s", diff)
	}
}

func TestToolchainEnvFallsBackToThePathWithoutARecord(t *testing.T) {
	bin := filepath.Join(t.TempDir(), "bin")
	found := map[string]string{
		"node":   program(t, bin, "node"),
		"claude": program(t, bin, "claude"),
	}
	env := tasks.ToolchainEnv{Store: toolchain.NewStore(t.TempDir()), Locate: locateIn(found)}

	got, err := env.Environment(t.Context())
	if err != nil {
		t.Fatalf("Environment() failed: %v", err)
	}

	want := tasks.Environment{ClaudePath: found["claude"], ToolDirs: []string{bin}}
	if diff := cmp.Diff(want, got); diff != "" {
		t.Errorf("Environment() differs (-want +got):\n%s", diff)
	}
}

func TestToolchainEnvFailsWhenAToolIsMissing(t *testing.T) {
	base := t.TempDir()
	node := program(t, base, "node")
	gone := filepath.Join(base, "gone", "claude")
	cases := []struct {
		name   string
		record *toolchain.Record
		found  map[string]string
	}{
		{name: "node is not on the PATH", found: map[string]string{"claude": node}},
		{name: "claude is not on the PATH", found: map[string]string{"node": node}},
		{name: "a recorded claude is gone", record: &toolchain.Record{Tasks: true, Node: toolchain.Tool{Path: node}, Claude: toolchain.Tool{Path: gone}}},
		{name: "tasks are off", record: &toolchain.Record{Tasks: false}, found: map[string]string{"node": node, "claude": node}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			store := toolchain.NewStore(t.TempDir())
			if tc.record != nil {
				if err := store.Save(*tc.record); err != nil {
					t.Fatal(err)
				}
			}
			env := tasks.ToolchainEnv{Store: store, Locate: locateIn(tc.found)}

			got, err := env.Environment(t.Context())

			if err == nil {
				t.Errorf("Environment() = %+v, want an error", got)
			}
		})
	}
}

func TestToolchainEnvAnswersTheStateFoldersWhenItCannotRunATask(t *testing.T) {
	env := tasks.ToolchainEnv{Store: toolchain.NewStore(t.TempDir()), Locate: locateIn(nil), AgenticStateDir: "/state/agentic", DashStateDir: "/state/dash"}

	got, err := env.Environment(t.Context())
	if err == nil {
		t.Fatalf("Environment() with no node on the PATH = %+v, want an error", got)
	}

	want := tasks.Environment{AgenticStateDir: "/state/agentic", DashStateDir: "/state/dash"}
	if diff := cmp.Diff(want, got); diff != "" {
		t.Errorf("Environment() with no node on the PATH differs (-want +got):\n%s", diff)
	}
}

func TestToolchainEnvAnswersWhereFlightRulesIs(t *testing.T) {
	bin := filepath.Join(t.TempDir(), "bin")
	found := map[string]string{
		"node":   program(t, bin, "node"),
		"claude": program(t, bin, "claude"),
	}
	cases := []struct {
		name  string
		found map[string]string
		want  string
	}{
		{name: "found", found: map[string]string{"flight-rules": "/rules/flight-rules"}, want: "/rules/flight-rules"},
		{name: "not installed"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			var searched []string
			env := tasks.ToolchainEnv{
				Store:  toolchain.NewStore(t.TempDir()),
				Locate: locateIn(found),
				LocateFlightRules: func(toolDirs []string) (string, error) {
					searched = toolDirs
					return locateIn(tc.found)("flight-rules")
				},
			}

			got, err := env.Environment(t.Context())
			if err != nil {
				t.Fatalf("Environment() failed: %v", err)
			}

			if got.FlightRulesPath != tc.want {
				t.Errorf("FlightRulesPath = %q, want %q", got.FlightRulesPath, tc.want)
			}
			if diff := cmp.Diff([]string{bin}, searched); diff != "" {
				t.Errorf("searched tool folders differ (-want +got):\n%s", diff)
			}
		})
	}
}
