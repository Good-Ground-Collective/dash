import { execFile } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import {
  chmod,
  copyFile,
  cp,
  mkdir,
  readdir,
  readFile,
  realpath,
  rm,
  stat,
  symlink,
  utimes,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { z } from 'zod';

import { DashHooksInstall } from '#src/__tests__/support/dash-hooks-install/dash-hooks-install.js';
import { InstallLockFixture } from '#src/__tests__/support/install-lock/install-lock-fixture.js';
import { RealWait } from '#src/__tests__/support/real-wait/real-wait.js';
import { RunTracker } from '#src/__tests__/support/run-tracker/run-tracker.js';
import { SleepRecord } from '#src/__tests__/support/sleep-record/sleep-record.js';
import { LauncherStubs } from '#src/__tests__/support/tool-launcher/launcher-stubs.js';
import { ToolLauncherProcess } from '#src/__tests__/support/tool-launcher/tool-launcher-process.js';

const pluginPackageSchema = z.object({
  dependencies: z.object({ '@good-ground-collective/dash-hooks': z.string() }),
});

export const pluginRoot = fileURLToPath(
  new URL('../../../../../plugins/dash-heartbeats', import.meta.url),
);

/** The launcher refreshes an install whose stamp is older than this many minutes (one day). */
const dueAfterMinutes = 24 * 60;
const hooksPackage = '@good-ground-collective/dash-hooks';

/**
 * How the stub `npm` behaves when it installs into its `--prefix`: `success` leaves a complete
 * install, `fail` exits non-zero after a partial one, `partial` exits zero with the package missing,
 * `kill` kills the launcher process that ran it mid-install, `hold` waits for `release()`, and `holdfail` waits for it and then fails.
 */
export type NpmMode =
  'success' | 'fail' | 'partial' | 'kill' | 'hold' | 'holdfail';

/** Where an existing install lives: the older flat layout, or the staged layout behind `current`. */
export type InstallLayout = 'flat' | 'staged';

/**
 * A throwaway plugin data directory plus a `PATH` holding stub `dash-hooks`, `npm` and `sleep`
 * executables that record what they are called with, so the real launcher script runs without a network or any
 * installed plugin.
 */
export class PluginLauncherSandbox {
  readonly directory = mkdtempSync(path.join(tmpdir(), 'dash-launcher-'));
  readonly record = path.join(this.directory, 'record.txt');
  readonly pluginData = path.join(this.directory, 'plugin-data');
  readonly binDirectory = path.join(this.directory, 'bin');
  readonly stamp = path.join(this.pluginData, 'refresh.stamp');
  readonly current = path.join(this.pluginData, 'current');
  readonly installs = path.join(this.pluginData, 'installs');
  readonly hooksTemplate = path.join(this.directory, 'dash-hooks-template');
  readonly release = path.join(this.directory, 'release');
  readonly stateDirectory = path.join(this.directory, 'state');
  readonly hooksLog = path.join(this.stateDirectory, 'hooks.log');
  readonly installLock = new InstallLockFixture({
    pluginData: this.pluginData,
  });
  /** Name of the install directory under `installs/` that `installDashHooks` seeds in the staged layout. */
  readonly seedInstall = 'seed-0';

  /** What the stub `sleep` recorded, to wait on the pauses of tool launchers and hooks. */
  readonly sleeps = new SleepRecord({
    file: `${this.record}.sleeps`,
    launcherPids: () =>
      new Set(
        this.toolLaunchers.flatMap((launcher) =>
          launcher.pid === undefined ? [] : [launcher.pid],
        ),
      ),
  });

  /** The plugin folder the launchers run from: the repository's, until `installInPluginRoot` copies it. */
  private root = pluginRoot;
  private readonly toolLaunchers: ToolLauncherProcess[] = [];
  private readonly runs = new RunTracker();

  /** Stub `dash-hooks`, `npm` and `sleep` executables on `PATH`. */
  async prepare(): Promise<void> {
    await mkdir(this.binDirectory, { recursive: true });
    await this.writeExecutable(this.hooksTemplate, LauncherStubs.DASH_HOOKS);
    await this.writeExecutable(
      path.join(this.binDirectory, 'dash-hooks'),
      LauncherStubs.DASH_HOOKS,
    );
    await this.writeExecutable(
      path.join(this.binDirectory, 'npm'),
      LauncherStubs.NPM,
    );
    await this.writeExecutable(
      path.join(this.binDirectory, 'sleep'),
      LauncherStubs.SLEEP,
    );
  }

  /** Marks `version` as the installed dash-hooks and the plugin's current `package.json` as already installed. */
  async installDashHooks(
    version: string,
    layout: InstallLayout = 'staged',
  ): Promise<void> {
    const installDirectory =
      layout === 'flat'
        ? this.pluginData
        : path.join(this.installs, this.seedInstall);
    await DashHooksInstall.write(installDirectory, version, this.hooksTemplate);
    await copyFile(
      path.join(pluginRoot, 'package.json'),
      path.join(installDirectory, 'package.json'),
    );
    if (layout === 'staged') {
      await symlink(path.join('installs', this.seedInstall), this.current);
    }
  }

  /**
   * Copies the plugin into the sandbox, as an image ships it, with dash-hooks `version` installed
   * inside the plugin's folder. Every later run uses that copy. Returns the copy's folder,
   * symlinks resolved.
   */
  async installInPluginRoot(version: string): Promise<string> {
    const copy = path.join(this.directory, 'plugin');
    await cp(pluginRoot, copy, {
      recursive: true,
      filter: (source) => path.basename(source) !== 'node_modules',
    });
    this.root = await realpath(copy);
    await DashHooksInstall.write(this.root, version, this.hooksTemplate);
    return this.root;
  }

  /** Runs the plugin's `bin/dash-hooks` as the Bash tool does: with no plugin variables, finding the install under `configDirectory`. */
  async runBinShim(args: string[], configDirectory: string): Promise<void> {
    const env = await this.environment();
    await promisify(execFile)(path.join(this.root, 'bin', 'dash-hooks'), args, {
      env: {
        PATH: env.PATH,
        STUB_RECORD: this.record,
        HOME: this.directory,
        CLAUDE_CONFIG_DIR: configDirectory,
      },
    });
  }

  /**
   * Seeds the legacy flat layout: only a `node_modules` holding dash-hooks `version` beside a
   * `package.json` that pins `range`, with no `current` link and no `installs/`.
   */
  async installLegacy(version: string, range: string): Promise<void> {
    await this.installDashHooks(version, 'flat');
    await writeFile(
      path.join(this.pluginData, 'package.json'),
      JSON.stringify({ dependencies: { [hooksPackage]: range } }),
    );
  }

  /** Adds a complete install named `name` under `installs/` that no longer is `current` and was last touched `minutes` ago. */
  async installRetired(name: string, minutes: number): Promise<void> {
    const directory = path.join(this.installs, name);
    const installedBin = path.join(directory, 'node_modules', '.bin');
    await mkdir(installedBin, { recursive: true });
    await copyFile(this.hooksTemplate, path.join(installedBin, 'dash-hooks'));
    await chmod(path.join(installedBin, 'dash-hooks'), 0o755);
    await this.backdate(directory, minutes);
  }

  /** Seeds an install at the plugin's pinned version whose refresh stamp is older than the one-day refresh interval, so the next launch refreshes it. */
  async installDue(layout: InstallLayout = 'staged'): Promise<void> {
    await this.installDashHooks(await this.pinnedVersion(), layout);
    await this.stampDue();
  }

  /** Writes a refresh stamp older than the one-day refresh interval, so the next launch refreshes the install. */
  async stampDue(): Promise<void> {
    await this.stampAged(dueAfterMinutes + 60);
  }

  /** The newest dash-hooks version the plugin's pin allows. */
  async pinnedVersion(): Promise<string> {
    const manifest = pluginPackageSchema.parse(
      JSON.parse(await readFile(path.join(pluginRoot, 'package.json'), 'utf8')),
    );
    return manifest.dependencies[hooksPackage].replace(/^\^/, '');
  }

  /** Writes a refresh stamp last touched `minutes` ago. */
  async stampAged(minutes: number): Promise<void> {
    await writeFile(this.stamp, '');
    const touchedAt = new Date(Date.now() - minutes * 60_000);
    await utimes(this.stamp, touchedAt, touchedAt);
  }

  async stampTime(): Promise<number> {
    return (await stat(this.stamp)).mtimeMs;
  }

  /** The environment Claude Code gives a hook command, with the stub `npm` set to `mode`. */
  async environment(
    env: Record<string, string> = {},
  ): Promise<Record<string, string>> {
    return {
      PATH: `${this.binDirectory}:${path.dirname(process.execPath)}:/usr/bin:/bin`,
      CLAUDE_PLUGIN_ROOT: this.root,
      CLAUDE_PLUGIN_DATA: this.pluginData,
      DASH_STATE_DIR: this.stateDirectory,
      STUB_RECORD: this.record,
      STUB_DASH_HOOKS: this.hooksTemplate,
      STUB_RELEASE: this.release,
      STUB_NPM_VERSION: await this.pinnedVersion(),
      ...env,
    };
  }

  /**
   * Runs the real launcher script with `args`; rejects if it exits non-zero. The sandbox keeps
   * track of the run, so `remove()` waits for it, and a caller that does not await it leaks no
   * unhandled rejection.
   */
  run(args: string[], env: Record<string, string> = {}): Promise<void> {
    return this.runs.track(this.execute(args, env));
  }

  /**
   * Starts the tool launcher script as Claude Code starts a plugin's server. An entry of `env` set
   * to `undefined` leaves that variable out of the environment.
   */
  async startToolLauncher(
    env: Record<string, string | undefined> = {},
  ): Promise<ToolLauncherProcess> {
    const launcher = new ToolLauncherProcess({
      script: path.join(this.root, 'scripts', 'dash-mcp.sh'),
      env: { ...(await this.environment()), ...env },
    });
    this.toolLaunchers.push(launcher);
    return launcher;
  }

  /** The process ID and parent process ID of the stub `dash-hooks mcp` once it has started. */
  async serverStart(): Promise<{ pid: number; parentPid: number }> {
    const line = await RealWait.untilFound(async () => {
      const [first] = await this.readLines(`${this.record}.server`);
      return first;
    }, 'the stub dash-hooks mcp to start');
    const [pid, parentPid] = z
      .tuple([z.number(), z.number()])
      .parse(line.split(' ').map(Number));
    return { pid, parentPid };
  }

  async receivedSignals(): Promise<string[]> {
    return this.readLines(`${this.record}.signals`);
  }

  /** What the installs and the tool launcher wrote to `install.log`. */
  async installLog(): Promise<string> {
    return readFile(path.join(this.pluginData, 'install.log'), 'utf8').catch(
      () => '',
    );
  }

  /** The lines the launcher wrote to `hooks.log`. */
  async hooksLogLines(): Promise<string[]> {
    const text = await readFile(this.hooksLog, 'utf8').catch(() => '');
    return text.split('\n').filter((line) => line !== '');
  }

  /** Lets a stub `npm` in `hold` mode finish its install. */
  async releaseNpm(): Promise<void> {
    await writeFile(this.release, '');
  }

  /** Waits until the stub `npm` has been called `count` times. */
  async waitForNpmCalls(count: number): Promise<void> {
    await this.waitUntil(
      `npm call count >= ${count}`,
      async () => (await this.npmCalls()).length >= count,
    );
  }

  /** Waits for a background refresh to release the install lock. */
  async settle(): Promise<void> {
    await this.installLock.waitUntilGone();
  }

  /** Backdates `file` to `minutes` ago. */
  async backdate(file: string, minutes: number): Promise<void> {
    const touchedAt = new Date(Date.now() - minutes * 60_000);
    await utimes(file, touchedAt, touchedAt);
  }

  async exists(file: string): Promise<boolean> {
    return stat(file).then(
      () => true,
      () => false,
    );
  }

  /** The install directory `current` points at, symlinks resolved. */
  async currentInstall(): Promise<string> {
    return realpath(this.current);
  }

  /** Names of every entry under `installs/`, staging directories included. */
  async installEntries(): Promise<string[]> {
    return (await readdir(this.installs).catch(() => [])).sort();
  }

  /** Names of the `installs/` entries that are staging directories, not finished installs. */
  async stagingEntries(): Promise<string[]> {
    return (await this.installEntries()).filter((entry) =>
      entry.startsWith('.staging-'),
    );
  }

  /** The `dash-hooks` path each hook invocation was started through. */
  async invokedPaths(): Promise<string[]> {
    return this.readLines(`${this.record}.invoked`);
  }

  /** The dash-hooks version recorded in the install at `directory`. */
  async installedVersion(directory: string): Promise<string | undefined> {
    const text = await readFile(
      path.join(directory, 'node_modules', hooksPackage, 'package.json'),
      'utf8',
    ).catch(() => undefined);
    return text === undefined
      ? undefined
      : z.object({ version: z.string() }).parse(JSON.parse(text)).version;
  }

  async received(): Promise<string[]> {
    return this.readLines(this.record);
  }

  async npmCalls(): Promise<string[]> {
    return (await this.received()).filter((line) => line.startsWith('npm '));
  }

  async hookCalls(): Promise<string[]> {
    return (await this.received()).filter((line) => !line.startsWith('npm '));
  }

  async remove(): Promise<void> {
    for (const launcher of this.toolLaunchers) {
      launcher.kill();
    }
    await this.releaseNpm();
    await this.runs.settled();
    await this.installLock.waitUntilNotHeldByLiveProcess();
    await rm(this.directory, { recursive: true, force: true });
  }

  private async execute(
    args: string[],
    env: Record<string, string>,
  ): Promise<void> {
    const script = path.join(this.root, 'scripts', 'dash-hooks.sh');
    await promisify(execFile)(script, args, {
      env: await this.environment(env),
    });
  }

  private async waitUntil(
    description: string,
    done: () => Promise<boolean>,
  ): Promise<void> {
    await RealWait.until(done, description);
  }

  private async readLines(file: string): Promise<string[]> {
    const text = await readFile(file, 'utf8').catch(() => '');
    return text.split('\n').filter((line) => line !== '');
  }

  private async writeExecutable(file: string, contents: string): Promise<void> {
    await writeFile(file, contents);
    await chmod(file, 0o755);
  }
}
