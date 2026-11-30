// Command bench-daemon pairs a bench with Dash and keeps the bench's key in the
// system keychain.
package main

import (
	"context"
	"fmt"
	"net/http"
	"os"
	"os/signal"
	"os/user"
	"path/filepath"
	"runtime"
	"syscall"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/command"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/keychain"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/service"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/settings"
)

const requestTimeout = 30 * time.Second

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

	daemon := &command.Daemon{
		Keys:     keychain.Keychain{},
		Settings: settings.NewFile(configDir),
		Out:      os.Stdout,
		OS:       runtime.GOOS,
		Service:  newServiceInstaller(configDir),

		HTTPClient: &http.Client{Timeout: requestTimeout},
	}
	return daemon.Execute(ctx, os.Args[1:])
}

func newServiceInstaller(configDir string) *service.Installer {
	executable, err := os.Executable()
	if err != nil {
		return nil
	}
	executable, err = filepath.EvalSymlinks(executable)
	if err != nil {
		return nil
	}
	current, err := user.Current()
	if err != nil {
		return nil
	}

	definition, err := service.For(runtime.GOOS, service.Environment{
		Executable: executable,
		Home:       current.HomeDir,
		ConfigDir:  configDir,
		Username:   current.Username,
		UID:        current.Uid,
	})
	if err != nil {
		return nil
	}
	return &service.Installer{Definition: definition, Runner: service.ExecRunner{}, Out: os.Stdout}
}
