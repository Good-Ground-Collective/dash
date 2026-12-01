package main

import (
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/backlog"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/selfupdate"
)

const updateTimeout = 5 * time.Minute

// newUpdater returns the updater for the running binary, which records its
// checks beside the metrics backlog. It returns nil when the binary's own path
// cannot be resolved, which leaves the daemon without updates.
func newUpdater(home string) *selfupdate.Updater {
	executable, err := os.Executable()
	if err != nil {
		return nil
	}
	executable, err = filepath.EvalSymlinks(executable)
	if err != nil {
		return nil
	}

	return &selfupdate.Updater{
		Current:    version,
		OS:         runtime.GOOS,
		Arch:       runtime.GOARCH,
		Repo:       selfupdate.DefaultRepo,
		APIURL:     selfupdate.DefaultAPIURL,
		HTTPClient: &http.Client{Timeout: updateTimeout},
		SigningKey: selfupdate.PinnedKey(),
		Executable: executable,
		StatePath:  filepath.Join(filepath.Dir(backlog.DefaultPath(os.Getenv, home)), "update-check.json"),
	}
}
