// Command bench-daemon pairs a bench with Dash and keeps the bench's key in the
// system keychain.
package main

import (
	"context"
	"fmt"
	"net/http"
	"os"
	"os/signal"
	"runtime"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/command"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/keychain"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/settings"
)

const requestTimeout = 30 * time.Second

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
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

		HTTPClient: &http.Client{Timeout: requestTimeout},
	}
	return daemon.Execute(ctx, os.Args[1:])
}
