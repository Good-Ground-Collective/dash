// Package command holds what each bench-daemon subcommand does: pair with
// Dash, report whether the bench is paired, run, install itself as a service,
// and unpair.
package command

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/harnessupdate"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/heartbeats"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/keychain"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/mailbox"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/missions"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/pairing"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/runstate"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sampling"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/selfupdate"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/service"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/settings"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/toolchain"
)

// ErrNotPaired means this machine has no key or no config for a bench, so it
// has to pair before it can do anything with Dash.
var ErrNotPaired = errors.New("this bench is not paired with Dash")

// ErrNoServiceManager means this operating system has no service manager the
// daemon can install itself into.
var ErrNoServiceManager = service.ErrUnsupportedOS

// KeyStore is where the daemon keeps the bench key. Location says where the
// key is, as the end of the sentence "The key is ...".
type KeyStore interface {
	Location() string
	SaveProbe(ctx context.Context) error
	DeleteProbe(ctx context.Context) error
	Key(ctx context.Context) (string, error)
	SaveKey(ctx context.Context, key string) error
	DeleteKey(ctx context.Context) error
}

// HeadlessKeys is the part of the key store a headless macOS install uses to
// keep the key where the LaunchDaemon can read it.
type HeadlessKeys interface {
	// FilePath is where the key file is.
	FilePath() string

	// CopyToFile copies the key from the login keychain into the key file and
	// reports whether it did; it copies nothing when the file already exists.
	// The keychain item stays until ForgetKeychainKey.
	CopyToFile(ctx context.Context) (bool, error)

	// DiscardFile removes the key file CopyToFile wrote.
	DiscardFile(ctx context.Context) error

	// ForgetKeychainKey deletes the login keychain's item for the key.
	ForgetKeychainKey(ctx context.Context) error

	// PreferFile makes the next pairing write the key file, not the keychain.
	PreferFile()
}

// Daemon is the bench daemon's subcommands and what they work with.
type Daemon struct {
	Keys KeyStore

	// HeadlessKeys moves and pairs the key into a file. It does so only when
	// HeadlessService is also set (a headless install on macOS).
	HeadlessKeys HeadlessKeys

	Settings settings.File
	Out      io.Writer

	// HTTPClient sends requests to Dash. A nil client means http.DefaultClient.
	HTTPClient *http.Client

	// HooksState is where the dash hooks on this bench keep their outbox, which
	// `run` forwards to Dash. Without it `run` forwards nothing.
	HooksState heartbeats.Dir

	// MailboxRoot is the folder the agents' session mailboxes sit in, whose
	// outboxes `run` forwards to Dash beside the heartbeats. Without it `run`
	// forwards no mailbox.
	MailboxRoot string

	// MailboxTiming says how often `run` asks Dash for answers and for the
	// owner's "I'm away" flag. The zero value is the defaults; its backoff
	// bounds, when zero, are Timing's.
	MailboxTiming mailbox.Timing

	// Missions reports the status of the flight-rules missions running on this
	// bench while `run` holds the single-sender claim: `run` fills in what it
	// knows and keeps the Reporter's Runner and timing. A nil Missions means
	// `run` reports no mission status.
	Missions *missions.Reporter

	// MissionMemory keeps the local copy of each running mission's notes while
	// `run` holds the single-sender claim: `run` fills in what it knows and
	// keeps the MemoryKeeper's timing. A nil MissionMemory means `run` keeps no
	// copy.
	MissionMemory *missions.MemoryKeeper

	// HooksConfigPath is the hooks' hooks.json, read for the agent name the
	// heartbeats are reported under.
	HooksConfigPath string

	// Getenv reads the environment the daemon runs in, for the reporter name
	// the hooks also take from it. A nil Getenv reads nothing.
	Getenv func(string) string

	// Host, Meter, Watcher and Finder read the bench for `run` to report to
	// Dash. Without all four `run` reports nothing but heartbeats.
	Host    sampling.Host
	Meter   sampling.Meter
	Watcher sampling.Watcher
	Finder  sampling.Finder

	// BacklogPath is the file that keeps metrics samples across a restart
	// while Dash is unreachable. Empty keeps them in memory only.
	BacklogPath string

	// ConfigCachePath is the file that keeps the last config Dash sent, so `run`
	// can start from it while Dash is unreachable. Empty keeps none, and `run`
	// then waits for Dash before it starts.
	ConfigCachePath string

	// Timing sets how often `run` reports. The zero value is the defaults.
	Timing sampling.Timing

	// Clock reads the time for the once-a-minute probe for Mission Control's
	// new address and for the time install stamps on the toolchain record. A
	// nil Clock means time.Now.
	Clock func() time.Time

	// OS is the bench's operating system, `darwin` or `linux`.
	OS string

	// Service installs the daemon into the operating system's service manager.
	// A nil Service means this operating system has none the daemon supports.
	Service *service.Installer

	// HeadlessService installs the daemon as a macOS LaunchDaemon that runs
	// with nobody logged in. It is nil where there is no such mode, which is
	// everywhere but macOS.
	HeadlessService *service.Installer

	// ServiceErr is why Service could not be built, when that was not because
	// the operating system has no supported service manager. It is ignored when
	// Service is set.
	ServiceErr error

	// Updater replaces the daemon's binary from the bench-daemon releases. A nil
	// Updater means this daemon does not update itself.
	Updater *selfupdate.Updater

	// HarnessUpdater updates the agent harnesses on this bench when Dash asks,
	// from the fixed allowlist in package harnessupdate. `run` connects a copy of
	// it to Dash and to what the agents are doing. A nil HarnessUpdater means
	// this daemon updates no harnesses.
	HarnessUpdater *harnessupdate.Updater

	// FolderTests tests, beside `run`, that the container engine can use the
	// bench's folders. Nil means none are tested.
	FolderTests FolderTests

	// Tasks runs the research tasks Dash queues for this bench. `run` starts a
	// copy of it connected to Dash, beside the harness updater, and a restart
	// for an update waits for its tasks. A nil Tasks means this daemon runs no
	// tasks.
	Tasks *tasks.Supervisor

	// RunStates are the state folders task runs have of their own, which `run`
	// forwards beside the bench-wide ones. A nil RunStates means those of Tasks.
	RunStates *runstate.Store

	// RunPoll is how often `run` looks at what a task run left. Zero means one
	// second.
	RunPoll time.Duration

	// RunLastTry is how long, a week after a task run ended, the daemon goes on
	// trying to send what it left without getting any further. Zero means
	// thirty minutes.
	RunLastTry time.Duration

	// RunLastTryLimit is how long the daemon tries that in all, however much
	// gets through. Zero means a day.
	RunLastTryLimit time.Duration

	// TasksOff says why this build runs no tasks, for the owner to read in
	// bench.info. It is empty when Tasks is set, or when nothing needs saying.
	TasksOff string

	// RestartWait is the longest a restart for an update waits for running
	// tasks to end. Zero means 30 minutes.
	RestartWait time.Duration

	// Toolchain records and rechecks the Node, claude and git that tasks need.
	// Install checks them before it installs the service. A nil Toolchain makes
	// install check nothing and status print no Tasks line. The tasks field of
	// bench.info comes from Host.Tasks, which is set separately.
	Toolchain *toolchain.Checker

	// BaseImage says whether the engine holds the image boxed tasks run in, for
	// status to explain a bench that still waits for it. Nil leaves it unsaid.
	BaseImage interface {
		HoldsBase(ctx context.Context) (bool, error)
	}

	restart  func()
	taskBusy *tasks.Busy

	// WaitBetweenPolls pauses while pairing waits for approval. A nil func
	// means a real timer.
	WaitBetweenPolls pairing.WaitFunc
}

type pairedBench struct {
	settings settings.Settings
	key      string

	// http, when set, is the client that notices the old Mission Control
	// address failing, in place of the Daemon's HTTPClient.
	http *http.Client
}

func (d *Daemon) benchHTTPClient(bench pairedBench) *http.Client {
	if bench.http != nil {
		return bench.http
	}
	return d.HTTPClient
}

func (d *Daemon) loadPairedBench(ctx context.Context) (pairedBench, error) {
	loaded, err := d.Settings.Load()
	if errors.Is(err, settings.ErrNotConfigured) {
		return pairedBench{}, ErrNotPaired
	}
	if err != nil {
		return pairedBench{}, err
	}

	key, err := d.Keys.Key(ctx)
	if errors.Is(err, keychain.ErrNoKey) {
		return pairedBench{}, fmt.Errorf("%w: no bench key found %s", ErrNotPaired, d.Keys.Location())
	}
	if err != nil {
		return pairedBench{}, err
	}
	return pairedBench{settings: loaded, key: key}, nil
}

func (d *Daemon) reporterName(benchID string) string {
	return heartbeats.ReporterName(d.Getenv, d.HooksConfigPath, benchID)
}

func (d *Daemon) say(format string, args ...any) {
	_, _ = fmt.Fprintf(d.Out, format+"\n", args...)
}

// serviceUnavailable says why there is no Service to install into: the cause
// when building it failed, or ErrNoServiceManager when the operating system has
// none the daemon supports.
func (d *Daemon) serviceUnavailable() error {
	if d.ServiceErr != nil {
		return d.ServiceErr
	}
	return ErrNoServiceManager
}

// installedService is the service the bench has installed: the headless one
// when its file exists, otherwise Service. It is nil when the operating system
// has no service manager the daemon supports.
func (d *Daemon) installedService() *service.Installer {
	if d.HeadlessService != nil && d.HeadlessService.Installed() {
		return d.HeadlessService
	}
	return d.Service
}
