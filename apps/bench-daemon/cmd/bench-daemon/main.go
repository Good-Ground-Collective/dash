// Command bench-daemon pairs a bench with Dash and keeps the bench's key in the
// system keychain, or in a systemd credential on a headless Linux machine.
package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"os/user"
	"path/filepath"
	"runtime"
	"sync"
	"syscall"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/backlog"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/command"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/harness"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/harnessupdate"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/heartbeats"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/keychain"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/keystore"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/machine"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/mailbox"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/missions"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/runnerbundle"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/runstate"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/service"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/settings"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/systemdcreds"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/tasks"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/toolchain"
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
	account, accountErr := currentAccount(runtime.GOOS)
	if accountErr == nil && managesService(runtime.GOOS, os.Args[1:]) {
		if err := adoptHome(account); err != nil {
			return err
		}
	}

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
	installer, headless, serviceErr := newServiceInstallers(configDir, account, accountErr)
	keys := newKeyStore(configDir, home)
	engine := docker.New(docker.Sockets{Env: os.Getenv, Home: home, System: docker.SystemSocket})
	stateDir := filepath.Dir(backlogPath)
	stacks := &sandbox.Builder{
		Engine:           engine,
		Caps:             benchCaps(settings.NewFile(configDir)),
		Version:          version,
		DevelopmentImage: os.Getenv(sandbox.DevelopmentImageVariable),
		Bench:            benchValue(stateDir, os.Stderr),
		HistoryPath:      filepath.Join(stateDir, "sandbox-history.json"),
		DiskLimits:       benchDisk(settings.NewFile(configDir)),
	}
	hooksState := heartbeats.ResolveDir(os.Getenv, home)
	tasksDir, runsDir := filepath.Join(stateDir, "tasks"), filepath.Join(stateDir, "runs")
	shared := tasks.SharedFolders(tasksDir, runsDir, runnerbundle.SharedFolder(stateDir), stateDir, hooksState.Root)
	stacks.VerdictPath = filepath.Join(stateDir, "folders-check")
	containers := toolchain.SandboxCheck{Engine: engine, RunsTasks: tasks.SandboxRequired, AsRoot: runsAsRoot(os.Geteuid(), os.Args[1:], account)}
	var folderTests command.FolderTests
	if tests, testing := setBenchFolders(os.Args[1:], &containers, stacks, shared); testing {
		folderTests = tests
	}
	tasksReader := toolchain.Checker{
		Sandbox: containers,
		Store:   toolchain.NewStore(configDir),
		Runner:  harnessRunner,
		RunnerWith: func(dirs []string) toolchain.Runner {
			return harnessRunner.WithDirs(dirs...)
		},
	}
	taskTools := tasks.ToolchainEnv{Store: tasksReader.Store, Locate: exec.LookPath, AgenticStateDir: mailboxRoot, DashStateDir: hooksState.Root}
	taskTools.LocateFlightRules = func(toolDirs []string) (string, error) {
		return harnessRunner.WithDirs(toolDirs...).Locate("flight-rules")
	}
	claudeSettings := harness.ClaudeSettings{ConfigDir: os.Getenv("CLAUDE_CONFIG_DIR"), Home: home}
	heartbeatsData := harness.ResolvePluginDataDir(os.Getenv, home)
	supervisor, tasksOff := newTasks(os.Getenv("BENCH_DAEMON_RUNNER"), stateDir, taskTools, tasksDir, hooksState.Missions(), harnessRunner, claudeSettings, containers, heartbeatsData, stacks)
	runStates := &runstate.Store{Dir: runsDir, Shared: []string{mailboxRoot, hooksState.Root}}
	if supervisor != nil {
		supervisor.States = runStates
	}
	daemon := &command.Daemon{
		Keys:     keys,
		Settings: settings.NewFile(configDir),
		Out:      os.Stdout,
		OS:       runtime.GOOS,
		Service:  installer,

		HeadlessService: headless,
		HeadlessKeys:    keys,

		Toolchain:       &tasksReader,
		BaseImage:       stacks,
		Clock:           time.Now,
		Host:            machine.Host{DaemonVersion: version, Tooling: &harness.PluginReader{Runner: harnessRunner, DataDir: heartbeatsData}, Tasks: tasksReader},
		Meter:           &machine.Meter{},
		Watcher:         &machine.Watcher{},
		Finder:          harness.Finder{Runner: harnessRunner},
		HarnessUpdater:  &harnessupdate.Updater{Home: home, Runner: harnessRunner, Finder: harness.Finder{Runner: harnessRunner}},
		Missions:        &missions.Reporter{Runner: harnessRunner, EnvFilePath: missions.ResolveEnvFilePath(os.Getenv, home), EnvFileOwner: os.Geteuid()},
		MissionMemory:   &missions.MemoryKeeper{},
		Tasks:           supervisor,
		FolderTests:     folderTests,
		RunStates:       runStates,
		TasksOff:        tasksOff,
		BacklogPath:     backlogPath,
		ConfigCachePath: filepath.Join(filepath.Dir(backlogPath), "last-config.json"),

		HooksState:      hooksState,
		HooksConfigPath: heartbeats.ResolveHooksConfigPath(os.Getenv, home),
		MailboxRoot:     mailboxRoot,
		Getenv:          os.Getenv,

		ServiceErr: serviceErr,

		HTTPClient: &http.Client{Timeout: requestTimeout},
		Updater:    newUpdater(home),
	}
	return daemon.Execute(ctx, os.Args[1:])
}

// newTasks is the template of the task supervisor that `run` starts: tasks
// are worked in folders under tasksDir, in clones found from the mission
// records in records, with the runner that runnerbundle finds: the one
// embedded in a release build, else the file devRunner names. It answers no
// supervisor, so the daemon runs no tasks, and the reason for the owner to
// read, when there is no runner or it could not be unpacked.
func newTasks(devRunner, stateDir string, tools tasks.ToolchainEnv, tasksDir, records string, runner harness.ExecRunner, claudeSettings, containers tasks.ClaimBlocker, heartbeatsData string, stacks *sandbox.Builder) (*tasks.Supervisor, string) {
	source, err := runnerbundle.New(runnerbundle.Options{
		StateDir:  stateDir,
		Node:      runnerbundle.RecordedNode{Store: tools.Store, Locate: tools.Locate},
		DevRunner: devRunner,
	})
	if err != nil {
		return nil, err.Error()
	}
	workspaces := tasks.NewGitWorkspaces(tasksDir, records, runner)
	stacks.Records = workspaces
	workspaces.Boxes = stacks
	boxing := &tasks.Boxing{OS: runtime.GOOS, StateDir: stateDir, Workspaces: workspaces, Runner: source, Images: stacks, Cleaner: stacks}
	return &tasks.Supervisor{
		Runner:         source,
		Env:            tools,
		Workspaces:     workspaces,
		Stacks:         taskStacks(tasks.SandboxRequired, stacks),
		Boxing:         taskBoxing(tasks.SandboxRequired, boxing),
		Plugins:        harness.PluginLister{Runner: runner, DataDir: heartbeatsData},
		Masker:         &mailbox.Masker{},
		ClaudeSettings: claudeSettings,
		GitVersion:     &tasks.GitCheck{Env: tools},
		Sandbox:        sandboxBlocker(tasks.SandboxRequired, containers),
	}, ""
}

// sandboxBlocker is what keeps a bench that cannot run containers from taking
// tasks: containers when a runtime is required, and otherwise nothing.
func sandboxBlocker(required bool, containers tasks.ClaimBlocker) tasks.ClaimBlocker {
	if !required {
		return nil
	}
	return containers
}

// taskStacks is what builds the stack of each task: stacks when tasks run in
// containers, and otherwise nothing.
func taskStacks(required bool, stacks tasks.Stacks) tasks.Stacks {
	if !required {
		return nil
	}
	return stacks
}

// taskBoxing is what runs each task in a container: boxing when tasks run in
// containers, and otherwise nothing.
func taskBoxing(required bool, boxing *tasks.Boxing) *tasks.Boxing {
	if !required {
		return nil
	}
	return boxing
}

// benchCaps reads the caps on task containers from config each time, so that a
// change applies to the next task.
func benchCaps(config settings.File) func() (sandbox.Caps, error) {
	return func() (sandbox.Caps, error) {
		set, err := config.SandboxCaps()
		if err != nil {
			return sandbox.Caps{}, err
		}
		return sandbox.CapsFrom(set)
	}
}

// benchValue answers the bench's value in stateDir, read until it can be had and
// then kept, so that a later failure to read it changes nothing about what this
// process takes for its own. While there is none to be had, nothing is marked
// or swept, and out is told once why.
func benchValue(stateDir string, out io.Writer) func() string {
	var mu sync.Mutex
	var kept string
	var told bool
	return func() string {
		mu.Lock()
		defer mu.Unlock()
		if kept != "" {
			return kept
		}
		value, err := sandbox.BenchValue(stateDir)
		if err != nil && !told {
			told = true
			_, _ = fmt.Fprintln(out, "bench-daemon: nothing left behind can be swept:", err)
		}
		kept = value
		return kept
	}
}

// benchDisk reads the limits on what tasks leave on disk from config each time,
// so that a change applies to the next clean-up.
func benchDisk(config settings.File) func() (sandbox.DiskLimits, error) {
	return func() (sandbox.DiskLimits, error) {
		set, err := config.SandboxDisk()
		if err != nil {
			return sandbox.DiskLimits{}, err
		}
		return sandbox.DiskFrom(set)
	}
}

// runsAsRoot says whether the daemon is root, as far as this command can tell.
// `status` run under sudo reports on the account the service is for, which is
// not root.
func runsAsRoot(euid int, args []string, account *user.User) bool {
	asked := len(args) > 0 && args[0] == "status" && account != nil && account.Uid != "0"
	return euid == 0 && !asked
}

// setBenchFolders gives check what says whether a container can use the bench's
// folders. The daemon that `run` starts tests them, with the tests it answers,
// and testing is true. Any other command reads what that daemon found, since it
// may be killed halfway or run as another user than the bench's.
func setBenchFolders(args []string, check *toolchain.SandboxCheck, stacks *sandbox.Builder, shared []sandbox.SharedFolder) (tests sandbox.FolderTests, testing bool) {
	if len(args) == 0 || args[0] != "run" {
		check.Folders = sandbox.RecordedFolders{Builder: stacks}
		return sandbox.FolderTests{}, false
	}
	stacks.Folders = shared
	check.Folders = stacks
	return stacks.FolderTests(), true
}

// currentAccount is the account the service is for. Only macOS installs a
// service as root on behalf of the sudo user, so elsewhere it is the current
// user, sudo or not.
func currentAccount(goos string) (*user.User, error) {
	if goos != "darwin" {
		current, err := user.Current()
		if err != nil {
			return nil, fmt.Errorf("resolve the current user: %w", err)
		}
		return current, nil
	}
	return service.Invoker{Getenv: os.Getenv, EUID: os.Geteuid(), LookupID: user.LookupId, Current: user.Current}.Account()
}

// managesService says whether, on goos, args name a subcommand that manages
// the service for the sudo user, the only ones that need that user's home. Any
// other subcommand run under sudo keeps root's home, so it writes root's files
// and not root-owned files in the user's home. Off macOS nothing adopts the
// sudo user's home.
func managesService(goos string, args []string) bool {
	if goos != "darwin" || len(args) == 0 {
		return false
	}
	switch args[0] {
	case "install", "uninstall", "status":
		return true
	default:
		return false
	}
}

// adoptHome points HOME at account's home directory, so that under sudo the
// config, state and log paths are the user's and not root's.
func adoptHome(account *user.User) error {
	if os.Getenv("HOME") == account.HomeDir {
		return nil
	}
	if err := os.Setenv("HOME", account.HomeDir); err != nil {
		return fmt.Errorf("use the home directory of %s: %w", account.Username, err)
	}
	return nil
}

// newServiceInstallers returns the installer for the operating system's usual
// service and, on macOS, the one for the headless LaunchDaemon, each knowing
// the other so installing one removes the other. Both are nil, with a nil
// error, when the operating system has no supported service manager, and nil
// with the cause when it could not work out what to install.
func newServiceInstallers(configDir string, account *user.User, accountErr error) (*service.Installer, *service.Installer, error) {
	if accountErr != nil {
		return nil, nil, accountErr
	}
	executable, err := os.Executable()
	if err != nil {
		return nil, nil, fmt.Errorf("find the bench-daemon executable: %w", err)
	}
	executable, err = filepath.EvalSymlinks(executable)
	if err != nil {
		return nil, nil, fmt.Errorf("resolve the bench-daemon executable path: %w", err)
	}

	env := service.Environment{
		Executable: executable,
		Home:       account.HomeDir,
		ConfigDir:  configDir,
		Username:   account.Username,
		UID:        account.Uid,
		GID:        account.Gid,
	}
	usual, err := service.For(runtime.GOOS, env)
	if errors.Is(err, service.ErrUnsupportedOS) {
		return nil, nil, nil
	}
	if err != nil {
		return nil, nil, fmt.Errorf("define the %s service: %w", runtime.GOOS, err)
	}
	installer := &service.Installer{Definition: usual, Runner: service.ExecRunner{}, Out: os.Stdout}

	headless, err := service.Headless(runtime.GOOS, env)
	if errors.Is(err, service.ErrHeadlessUnsupported) {
		return installer, nil, nil
	}
	if err != nil {
		return nil, nil, fmt.Errorf("define the headless %s service: %w", runtime.GOOS, err)
	}
	installer.Other = headless
	return installer, &service.Installer{Definition: headless, Other: usual, Runner: service.ExecRunner{}, Out: os.Stdout}, nil
}

// newKeyStore keeps the key in the system keychain (on macOS the login keychain
// under home, or the key file in the config directory once a headless install
// has moved it there), and on Linux falls back to a systemd credential in the
// config directory.
func newKeyStore(configDir, home string) *keystore.Store {
	if runtime.GOOS == "darwin" {
		file := keystore.File{Path: filepath.Join(configDir, "bench-daemon", "bench-api-key")}
		return keystore.NewWithKeyFile(keychain.New(home), file)
	}
	if runtime.GOOS != "linux" {
		return keystore.New(keychain.New(home), nil)
	}
	credentials := systemdcreds.Store{
		Runner: systemdcreds.ExecRunner{},
		Path:   filepath.Join(configDir, "bench-daemon", "bench-api-key.cred"),
	}
	return keystore.New(keychain.New(home), credentials)
}
