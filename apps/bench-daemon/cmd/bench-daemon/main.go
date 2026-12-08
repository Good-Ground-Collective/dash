// Command bench-daemon pairs a bench with Dash and keeps the bench's key in the
// system keychain, or in a systemd credential on a headless Linux machine.
package main

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"os"
	"os/signal"
	"os/user"
	"path/filepath"
	"runtime"
	"syscall"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/backlog"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/command"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/harness"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/harnessupdate"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/heartbeats"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/keychain"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/keystore"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/machine"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/missions"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/service"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/settings"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/systemdcreds"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const requestTimeout = 30 * time.Second

// version is the release the daemon was built from, set by bin/build-release.
//
//nolint:gochecknoglobals // the linker sets it at release build time
var version = "dev"

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	context.AfterFunc(ctx, stop)
	defer stop()

	if err := run(ctx); err != nil {
		fmt.Fprintln(os.Stderr, "bench-daemon:", err)
		stop()
		os.Exit(1)
	}
}

func run(ctx context.Context) error {
	configDir, err := os.UserConfigDir()
	if err != nil {
		return fmt.Errorf("find the user config directory: %w", err)
	}

	home, err := os.UserHomeDir()
	if err != nil {
		return fmt.Errorf("find the home directory: %w", err)
	}

	mailboxRoot, err := standards.MailboxRoot(os.Getenv, home)
	if err != nil {
		return fmt.Errorf("find the mailbox folder: %w", err)
	}

	backlogPath := backlog.DefaultPath(os.Getenv, home)
	harnessRunner := harness.ExecRunner{Path: os.Getenv("PATH"), Dirs: harness.UserInstallDirs(home)}
	installer, serviceErr := newServiceInstaller(configDir)
	daemon := &command.Daemon{
		Keys:     newKeyStore(configDir),
		Settings: settings.NewFile(configDir),
		Out:      os.Stdout,
		OS:       runtime.GOOS,
		Service:  installer,

		Host:            machine.Host{DaemonVersion: version},
		Meter:           &machine.Meter{},
		Watcher:         &machine.Watcher{},
		Finder:          harness.Finder{Runner: harnessRunner},
		HarnessUpdater:  &harnessupdate.Updater{Runner: harnessRunner, Finder: harness.Finder{Runner: harnessRunner}},
		Missions:        &missions.Reporter{Runner: harnessRunner, EnvFilePath: missions.ResolveEnvFilePath(os.Getenv, home), EnvFileOwner: os.Geteuid()},
		BacklogPath:     backlogPath,
		ConfigCachePath: filepath.Join(filepath.Dir(backlogPath), "last-config.json"),

		HooksState:      heartbeats.ResolveDir(os.Getenv, home),
		HooksConfigPath: heartbeats.ResolveHooksConfigPath(os.Getenv, home),
		MailboxRoot:     mailboxRoot,
		Getenv:          os.Getenv,

		ServiceErr: serviceErr,

		HTTPClient: &http.Client{Timeout: requestTimeout},
		Updater:    newUpdater(home),
	}
	return daemon.Execute(ctx, os.Args[1:])
}

// newServiceInstaller returns a nil installer and a nil error when the
// operating system has no supported service manager, and a nil installer with
// the cause when it could not work out what to install.
func newServiceInstaller(configDir string) (*service.Installer, error) {
	executable, err := os.Executable()
	if err != nil {
		return nil, fmt.Errorf("find the bench-daemon executable: %w", err)
	}
	executable, err = filepath.EvalSymlinks(executable)
	if err != nil {
		return nil, fmt.Errorf("resolve the bench-daemon executable path: %w", err)
	}
	current, err := user.Current()
	if err != nil {
		return nil, fmt.Errorf("resolve the current user: %w", err)
	}

	definition, err := service.For(runtime.GOOS, service.Environment{
		Executable: executable,
		Home:       current.HomeDir,
		ConfigDir:  configDir,
		Username:   current.Username,
		UID:        current.Uid,
	})
	if errors.Is(err, service.ErrUnsupportedOS) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("define the %s service: %w", runtime.GOOS, err)
	}
	return &service.Installer{Definition: definition, Runner: service.ExecRunner{}, Out: os.Stdout}, nil
}

// newKeyStore keeps the key in the system keychain, and on Linux falls back to
// a systemd credential in the config directory.
func newKeyStore(configDir string) *keystore.Store {
	if runtime.GOOS != "linux" {
		return keystore.New(keychain.Keychain{}, nil)
	}
	credentials := systemdcreds.Store{
		Runner: systemdcreds.ExecRunner{},
		Path:   filepath.Join(configDir, "bench-daemon", "bench-api-key.cred"),
	}
	return keystore.New(keychain.Keychain{}, credentials)
}
