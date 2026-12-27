package command_test

import (
	"bytes"
	"context"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/command"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dashtest"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/heartbeats"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/keychain"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/service"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/servicetest"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/settings"
)

const secretKey = "dash_bench_SECRET-KEY-VALUE"

type memoryKeys struct {
	mu          sync.Mutex
	readErr     error
	reads       int
	key         string
	probe       bool
	writeProbe  error
	deleteProbe error
	deleteErr   error
}

func (m *memoryKeys) Location() string { return "in the memory keychain" }

func (m *memoryKeys) SaveProbe(_ context.Context) error {
	if m.writeProbe != nil {
		return m.writeProbe
	}
	m.probe = true
	return nil
}

func (m *memoryKeys) DeleteProbe(_ context.Context) error {
	if m.deleteProbe != nil {
		return m.deleteProbe
	}
	m.probe = false
	return nil
}

func (m *memoryKeys) failReads(err error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.readErr = err
}

func (m *memoryKeys) readCount() int {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.reads
}

func (m *memoryKeys) Key(_ context.Context) (string, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.reads++
	if m.readErr != nil {
		return "", m.readErr
	}
	if m.key == "" {
		return "", keychain.ErrNoKey
	}
	return m.key, nil
}

func (m *memoryKeys) SaveKey(_ context.Context, key string) error {
	m.key = key
	return nil
}

func (m *memoryKeys) failDeletes(err error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.deleteErr = err
}

func (m *memoryKeys) DeleteKey(_ context.Context) error {
	if m.deleteErr != nil {
		return m.deleteErr
	}
	if m.key == "" {
		return keychain.ErrNoKey
	}
	m.key = ""
	return nil
}

type bench struct {
	daemon *command.Daemon
	keys   *memoryKeys
	out    *bytes.Buffer
	dir    string
	state  heartbeats.Dir

	services *servicetest.Runner
}

func newBench(t *testing.T, server *dashtest.Server) bench {
	t.Helper()

	dir := t.TempDir()
	keys := &memoryKeys{}
	out := &bytes.Buffer{}
	services := &servicetest.Runner{}
	state := heartbeats.Dir{Root: filepath.Join(dir, "hooks-state")}
	daemon := &command.Daemon{
		Keys:     keys,
		Settings: settings.NewFile(dir),
		Out:      out,
		OS:       "linux",
		Service: &service.Installer{
			Definition: service.Systemd{Environment: service.Environment{
				Executable: filepath.Join(dir, "bin", "bench-daemon"),
				Home:       dir,
				ConfigDir:  filepath.Join(dir, "service-config"),
				Username:   "bench",
			}},
			Runner: services,
			Out:    out,
		},
		HooksState:       state,
		HooksConfigPath:  filepath.Join(dir, "hooks.json"),
		WaitBetweenPolls: func(context.Context, time.Duration) error { return nil },
	}
	return bench{daemon: daemon, keys: keys, out: out, dir: dir, state: state, services: services}
}

func newServer(t *testing.T, options dashtest.Options) *dashtest.Server {
	t.Helper()
	options.APIKey = secretKey
	options.BenchID = "bench-7"
	options.PersonalCredentials = &dash.RunCredentials{Claude: dash.ClaudeCredential{TokenID: "personal-token-1", Token: "fake-default-claude-value"}}
	return dashtest.New(t, options)
}

func filesContaining(t *testing.T, dir, text string) []string {
	t.Helper()

	var found []string
	err := filepath.WalkDir(dir, func(path string, entry fs.DirEntry, err error) error {
		if err != nil || entry.IsDir() {
			return err
		}
		content, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		if strings.Contains(string(content), text) {
			found = append(found, path)
		}
		return nil
	})
	if err != nil {
		t.Fatalf("walk %s: %v", dir, err)
	}
	return found
}
