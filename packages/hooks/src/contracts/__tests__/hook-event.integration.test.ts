/* eslint-disable max-lines -- one file per source file, and the launcher scenarios share its sandbox */
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  PluginLauncherSandbox,
  pluginRoot,
} from '#src/__tests__/support/plugin-launcher-sandbox.js';

const oneDay = 24 * 60;

describe('dash-heartbeats launcher keeps dash-hooks current', () => {
  let sandbox: PluginLauncherSandbox;

  beforeEach(async () => {
    sandbox = new PluginLauncherSandbox();
    await sandbox.prepare();
  });

  afterEach(async () => {
    await sandbox.remove();
  });

  it('reinstalls before the session starts when the installed version is outside the pin', async () => {
    await sandbox.installDashHooks('1.1.0');

    await sandbox.run(['session-start']);

    const calls = await sandbox.npmCalls();
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatch(/^npm install /);
    expect(await sandbox.hookCalls()).toEqual(['session-start']);
  });

  it('reinstalls when no dash-hooks is installed under the data directory', async () => {
    await sandbox.run(['session-start']);

    expect(await sandbox.npmCalls()).toEqual([
      expect.stringMatching(/^npm install /),
    ]);
  });

  it('refreshes in the background when the last refresh is older than the interval', async () => {
    await sandbox.installDue();
    const staleTime = await sandbox.stampTime();

    await sandbox.run(['session-start']);
    await sandbox.settle();

    const calls = await sandbox.npmCalls();
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatch(/^npm install /);
    expect(await sandbox.stampTime()).toBeGreaterThan(staleTime);
    expect(await sandbox.hookCalls()).toEqual(['session-start']);
  });

  it('refreshes when the refresh interval is overridden below the stamp age', async () => {
    await sandbox.installDashHooks(await sandbox.pinnedVersion());
    await sandbox.stampAged(10);

    await sandbox.run(['session-start'], {
      DASH_HOOKS_REFRESH_MINUTES: '5',
    });
    await sandbox.settle();

    expect(await sandbox.npmCalls()).toEqual([
      expect.stringMatching(/^npm install /),
    ]);
  });

  it('makes no npm call when the last refresh is within the interval', async () => {
    await sandbox.installDashHooks(await sandbox.pinnedVersion());
    await sandbox.stampAged(5);

    await sandbox.run(['session-start']);
    await sandbox.settle();

    expect(await sandbox.npmCalls()).toEqual([]);
    expect(await sandbox.hookCalls()).toEqual(['session-start']);
  });
});

describe('dash-heartbeats launcher leaves working installs alone', () => {
  let sandbox: PluginLauncherSandbox;

  beforeEach(async () => {
    sandbox = new PluginLauncherSandbox();
    await sandbox.prepare();
  });

  afterEach(async () => {
    await sandbox.remove();
  });

  it('makes no npm call for events other than session start while the install satisfies the pin', async () => {
    await sandbox.installDashHooks(await sandbox.pinnedVersion());

    await sandbox.run(['session-end']);

    expect(await sandbox.npmCalls()).toEqual([]);
    expect(await sandbox.hookCalls()).toEqual(['session-end']);
    expect(await sandbox.hooksLogLines()).toEqual([]);
  });

  it('keeps the existing install working when the reinstall fails', async () => {
    await sandbox.installDashHooks('1.1.0');

    await sandbox.run(['session-start'], { STUB_NPM_MODE: 'fail' });

    expect(await sandbox.npmCalls()).toHaveLength(1);
    expect(await sandbox.hookCalls()).toEqual(['session-start']);
  });

  it('keeps the existing install working when the background refresh fails', async () => {
    await sandbox.installDue();

    await sandbox.run(['session-start'], { STUB_NPM_MODE: 'fail' });
    await sandbox.settle();
    await sandbox.run(['session-end'], { STUB_NPM_MODE: 'fail' });

    expect(await sandbox.hookCalls()).toEqual(['session-start', 'session-end']);
  });
});

describe('dash-heartbeats launcher swaps installs in atomically', () => {
  let sandbox: PluginLauncherSandbox;

  beforeEach(async () => {
    sandbox = new PluginLauncherSandbox();
    await sandbox.prepare();
  });

  afterEach(async () => {
    await sandbox.remove();
  });

  it('swaps the refreshed install in and removes the one it replaced', async () => {
    await sandbox.installDue();

    await sandbox.run(['session-start'], { DASH_HOOKS_RETIRE_MINUTES: '0' });
    await sandbox.settle();

    const entries = await sandbox.installEntries();
    expect(entries).toHaveLength(1);
    expect(entries).not.toContain(sandbox.seedInstall);
    expect(await sandbox.currentInstall()).toBe(
      await realpath(path.join(sandbox.installs, entries[0] ?? '')),
    );
    expect(await sandbox.installedVersion(sandbox.current)).toBe(
      await sandbox.pinnedVersion(),
    );
  });

  it('runs hooks from the complete install while a refresh is in progress', async () => {
    await sandbox.installDue();

    await sandbox.run(['session-start'], { STUB_NPM_MODE: 'hold' });
    await sandbox.waitForNpmCalls(1);
    await sandbox.run(['session-end']);

    const seedInstallPath = path.join(
      await realpath(sandbox.installs),
      sandbox.seedInstall,
    );
    expect(await sandbox.currentInstall()).toBe(seedInstallPath);
    expect((await sandbox.stagingEntries()).length).toBe(1);
    expect(await sandbox.invokedPaths()).toEqual([
      path.join(seedInstallPath, 'node_modules', '.bin', 'dash-hooks'),
      path.join(seedInstallPath, 'node_modules', '.bin', 'dash-hooks'),
    ]);

    await sandbox.releaseNpm();
    await sandbox.settle();
    await sandbox.run(['session-end']);

    const invoked = await sandbox.invokedPaths();
    expect(invoked.at(-1)).not.toContain(sandbox.seedInstall);
    expect(invoked.at(-1)).not.toContain('/current/');
    expect(invoked.at(-1)).toContain(await sandbox.currentInstall());
  });
});

describe('dash-heartbeats launcher retires replaced installs', () => {
  let sandbox: PluginLauncherSandbox;

  beforeEach(async () => {
    sandbox = new PluginLauncherSandbox();
    await sandbox.prepare();
  });

  afterEach(async () => {
    await sandbox.remove();
  });

  it('keeps the replaced install for running relays until the retirement period passes', async () => {
    await sandbox.installDue();

    await sandbox.run(['session-start']);
    await sandbox.settle();

    const seedDirectory = path.join(sandbox.installs, sandbox.seedInstall);
    expect(await sandbox.installEntries()).toHaveLength(2);
    expect(
      await sandbox.exists(
        path.join(seedDirectory, 'node_modules', '.bin', 'dash-hooks'),
      ),
    ).toBe(true);
  });

  it('removes a replaced install once the retirement period has passed', async () => {
    await sandbox.installDue();
    await sandbox.installRetired('replaced-0', oneDay + 60);

    await sandbox.run(['session-start']);
    await sandbox.settle();

    const entries = await sandbox.installEntries();
    expect(entries).not.toContain('replaced-0');
    expect(entries).toContain(sandbox.seedInstall);
    expect(entries).toHaveLength(2);
  });
});

describe('dash-heartbeats launcher leaves the previous install in use when a refresh does not finish', () => {
  let sandbox: PluginLauncherSandbox;

  beforeEach(async () => {
    sandbox = new PluginLauncherSandbox();
    await sandbox.prepare();
  });

  afterEach(async () => {
    await sandbox.remove();
  });

  it.each(['fail', 'partial'] as const)(
    'leaves the previous install in use and cleans up when the refresh ends as %s',
    async (mode) => {
      await sandbox.installDue();

      await sandbox.run(['session-start'], { STUB_NPM_MODE: mode });
      await sandbox.settle();
      await sandbox.run(['session-end']);

      expect(await sandbox.installEntries()).toEqual([sandbox.seedInstall]);
      expect(await sandbox.currentInstall()).toBe(
        path.join(await realpath(sandbox.installs), sandbox.seedInstall),
      );
      expect(await sandbox.hookCalls()).toEqual([
        'session-start',
        'session-end',
      ]);
    },
  );

  it('leaves the previous install in use when the refresh is killed mid-run, and cleans up its debris on the next refresh', async () => {
    await sandbox.installDue();

    await sandbox.run(['session-start'], { STUB_NPM_MODE: 'kill' });
    await sandbox.waitForNpmCalls(1);
    await sandbox.run(['session-end']);

    const debris = await sandbox.stagingEntries();
    expect(debris).toHaveLength(1);
    expect(await sandbox.installEntries()).toContain(sandbox.seedInstall);
    expect(await sandbox.currentInstall()).toBe(
      path.join(await realpath(sandbox.installs), sandbox.seedInstall),
    );
    expect(await sandbox.hookCalls()).toEqual(['session-start', 'session-end']);

    await sandbox.lockAged(11);
    await sandbox.stampDue();
    await sandbox.run(['session-start'], { DASH_HOOKS_RETIRE_MINUTES: '0' });
    await sandbox.settle();

    const entries = await sandbox.installEntries();
    expect(await sandbox.stagingEntries()).toEqual([]);
    expect(entries).toHaveLength(1);
    expect(entries).not.toContain(sandbox.seedInstall);
  });
});

describe('dash-heartbeats launcher migrates a flat install without a gap in heartbeats', () => {
  let sandbox: PluginLauncherSandbox;

  beforeEach(async () => {
    sandbox = new PluginLauncherSandbox();
    await sandbox.prepare();
  });

  afterEach(async () => {
    await sandbox.remove();
  });

  it('keeps running hooks from a flat install until the staged one replaces it', async () => {
    await sandbox.installDue('flat');
    const flatBin = path.join(
      await realpath(sandbox.pluginData),
      'node_modules',
      '.bin',
      'dash-hooks',
    );

    await sandbox.run(['session-start'], { STUB_NPM_MODE: 'hold' });
    await sandbox.waitForNpmCalls(1);
    await sandbox.run(['session-end']);

    expect(await sandbox.invokedPaths()).toEqual([flatBin, flatBin]);

    await sandbox.releaseNpm();
    await sandbox.settle();
    await sandbox.run(['session-end']);

    expect((await sandbox.invokedPaths()).at(-1)).toContain(
      await sandbox.currentInstall(),
    );
    expect(
      await sandbox.exists(path.join(sandbox.pluginData, 'node_modules')),
    ).toBe(true);
  });

  it('removes the flat files once the staged install has replaced them and the retirement period has passed', async () => {
    await sandbox.installDue('flat');
    await sandbox.run(['session-start']);
    await sandbox.settle();

    const entries = await sandbox.installEntries();
    expect(entries).toHaveLength(1);
    expect(await sandbox.currentInstall()).toBe(
      await realpath(path.join(sandbox.installs, entries[0] ?? '')),
    );

    await sandbox.backdate(
      path.join(sandbox.pluginData, 'node_modules'),
      oneDay + 60,
    );
    await sandbox.stampDue();
    await sandbox.run(['session-start']);
    await sandbox.settle();

    expect(
      await sandbox.exists(path.join(sandbox.pluginData, 'node_modules')),
    ).toBe(false);
    expect(
      await sandbox.exists(path.join(sandbox.pluginData, 'package.json')),
    ).toBe(false);
  });
});

describe('dash-heartbeats launcher checks the pin on every hook call', () => {
  let sandbox: PluginLauncherSandbox;

  beforeEach(async () => {
    sandbox = new PluginLauncherSandbox();
    await sandbox.prepare();
  });

  afterEach(async () => {
    await sandbox.remove();
  });

  it('installs the pin in the background and warns when a legacy install is below it', async () => {
    await sandbox.installLegacy('1.6.1', '^1.3.0');

    await sandbox.run(['pre-tool-use']);
    await sandbox.waitForNpmCalls(1);
    await sandbox.settle();

    expect(await sandbox.hookCalls()).toEqual(['pre-tool-use']);
    expect(await sandbox.installedVersion(await sandbox.currentInstall())).toBe(
      await sandbox.pinnedVersion(),
    );
    expect(await sandbox.hooksLogLines()).toEqual([
      expect.stringMatching(
        new RegExp(
          `^\\d{4}-\\d{2}-\\d{2}T[\\d:]+Z pre-tool-use pid=\\d+ dash-hooks 1\\.6\\.1 is below the plugin pin \\^${(await sandbox.pinnedVersion()).replaceAll('.', '\\.')}$`,
        ),
      ),
    ]);
  });

  it('runs the next call from the new install', async () => {
    await sandbox.installLegacy('1.6.1', '^1.3.0');

    await sandbox.run(['pre-tool-use']);
    await sandbox.settle();
    await sandbox.run(['post-tool-use']);

    const invoked = await sandbox.invokedPaths();
    expect(invoked).toHaveLength(2);
    expect(invoked[1]).toContain('/installs/');
    expect(await sandbox.npmCalls()).toHaveLength(1);
  });

  it('starts no second install while one is running', async () => {
    await sandbox.installLegacy('1.6.1', '^1.3.0');

    await sandbox.run(['pre-tool-use'], { STUB_NPM_MODE: 'hold' });
    await sandbox.waitForNpmCalls(1);
    await sandbox.run(['pre-tool-use'], { STUB_NPM_MODE: 'hold' });
    await sandbox.releaseNpm();
    await sandbox.settle();

    expect(await sandbox.npmCalls()).toHaveLength(1);
  });

  it('starts no install and writes no log line when the install satisfies the pin', async () => {
    await sandbox.installDashHooks(await sandbox.pinnedVersion());
    await sandbox.stampAged(0);

    await sandbox.run(['pre-tool-use']);
    await sandbox.settle();

    expect(await sandbox.npmCalls()).toEqual([]);
    expect(await sandbox.hooksLogLines()).toEqual([]);
  });
});

describe('dash-heartbeats launcher throttles pin installs', () => {
  let sandbox: PluginLauncherSandbox;

  beforeEach(async () => {
    sandbox = new PluginLauncherSandbox();
    await sandbox.prepare();
  });

  afterEach(async () => {
    await sandbox.remove();
  });

  it('runs a failing install once and warns once across calls inside the retry window', async () => {
    await sandbox.installLegacy('1.6.1', '^1.3.0');

    for (const event of ['pre-tool-use', 'post-tool-use', 'pre-tool-use']) {
      await sandbox.run([event], { STUB_NPM_MODE: 'fail' });
      await sandbox.settle();
    }

    expect(await sandbox.npmCalls()).toHaveLength(1);
    const lines = await sandbox.hooksLogLines();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('is below the plugin pin');
  });

  it('retries the install once the retry window has passed', async () => {
    await sandbox.installLegacy('1.6.1', '^1.3.0');

    await sandbox.run(['pre-tool-use'], { STUB_NPM_MODE: 'fail' });
    await sandbox.settle();
    await sandbox.run(['pre-tool-use'], {
      STUB_NPM_MODE: 'fail',
      DASH_HOOKS_PIN_RETRY_MINUTES: '0',
    });
    await sandbox.settle();

    expect(await sandbox.npmCalls()).toHaveLength(2);
  });

  it('moves a legacy install that meets the pin under installs/ without a warning', async () => {
    await sandbox.installLegacy(await sandbox.pinnedVersion(), '^1.12.0');
    await writeFile(
      path.join(sandbox.pluginData, 'package.json'),
      await readFile(path.join(pluginRoot, 'package.json')),
    );

    await sandbox.run(['pre-tool-use']);
    await sandbox.waitForNpmCalls(1);
    await sandbox.settle();

    expect(await sandbox.currentInstall()).toContain('/installs/');
    expect(await sandbox.hooksLogLines()).toEqual([]);
  });
});

const shortWait = { DASH_MCP_WAIT_SECONDS: '1' };
const notReady = "the plugin's dash-hooks install was not ready";
const started = { code: 0, signal: null };
const gaveUp = { code: 1, signal: null };

describe('dash-heartbeats tool launcher starts the server from an install that meets the pin', () => {
  let sandbox: PluginLauncherSandbox;

  beforeEach(async () => {
    sandbox = new PluginLauncherSandbox();
    await sandbox.prepare();
    await sandbox.installDashHooks(await sandbox.pinnedVersion());
  });

  afterEach(async () => {
    await sandbox.remove();
  });

  it('runs dash-hooks mcp at once, with no install and nothing logged', async () => {
    const launcher = await sandbox.startToolLauncher();
    launcher.closeInput();

    expect(await launcher.exit()).toEqual(started);
    expect(await sandbox.hookCalls()).toEqual(['mcp']);
    expect(await sandbox.npmCalls()).toEqual([]);
    expect(await sandbox.installLog()).toBe('');
  });

  it('passes stdin to the server untouched and prints only what the server prints', async () => {
    const launcher = await sandbox.startToolLauncher();
    const messages = '{"id":1}\n{"id":2,"text":"é ✓"}\n\nno newline';

    launcher.write(messages);
    launcher.closeInput();

    expect(await launcher.exit()).toEqual(started);
    expect(launcher.stdout).toBe(messages);
    expect(launcher.stderr).toBe('');
  });

  it('becomes the server, keeping its process ID and its parent, so the server gets the signals', async () => {
    const launcher = await sandbox.startToolLauncher();

    const server = await sandbox.serverStart();
    launcher.signal('SIGTERM');

    expect(server).toEqual({ pid: launcher.pid, parentPid: process.pid });
    expect(await launcher.exit()).toEqual(started);
    expect(await sandbox.receivedSignals()).toEqual(['TERM']);
  });
});

describe('dash-heartbeats tool launcher waits for an install that is running', () => {
  let sandbox: PluginLauncherSandbox;

  beforeEach(async () => {
    sandbox = new PluginLauncherSandbox();
    await sandbox.prepare();
  });

  afterEach(async () => {
    await sandbox.remove();
  });

  it('starts the server once a first install finishes, with the input it was already sent', async () => {
    const hook = sandbox.run(['session-start'], { STUB_NPM_MODE: 'hold' });
    await sandbox.waitForNpmCalls(1);
    const launcher = await sandbox.startToolLauncher();
    launcher.write('{"id":1}\n');
    await sandbox.waitForLauncherWaiting();

    expect(await sandbox.hookCalls()).toEqual([]);

    await sandbox.releaseNpm();
    await hook;
    launcher.closeInput();

    expect(await launcher.exit()).toEqual(started);
    expect(launcher.stdout).toBe('{"id":1}\n');
    expect(await sandbox.hookCalls()).toContain('mcp');
  });

  it('never runs an install below the pin, and starts the new one when it lands', async () => {
    await sandbox.installDashHooks('1.1.0');
    const hook = sandbox.run(['session-start'], { STUB_NPM_MODE: 'hold' });
    await sandbox.waitForNpmCalls(1);
    const launcher = await sandbox.startToolLauncher();
    await sandbox.waitForLauncherWaiting();

    expect(await sandbox.invokedPaths()).toEqual([]);

    await sandbox.releaseNpm();
    await hook;
    launcher.closeInput();

    expect(await launcher.exit()).toEqual(started);
    const invoked = await sandbox.invokedPaths();
    expect(invoked).toHaveLength(2);
    expect(invoked.join('\n')).not.toContain(sandbox.seedInstall);
  });
});

describe('dash-heartbeats tool launcher shares one install between sessions and stops on request', () => {
  let sandbox: PluginLauncherSandbox;

  beforeEach(async () => {
    sandbox = new PluginLauncherSandbox();
    await sandbox.prepare();
  });

  afterEach(async () => {
    await sandbox.remove();
  });

  it('lets two sessions that start together make one npm call and both start their servers', async () => {
    const first = sandbox.run(['session-start'], { STUB_NPM_MODE: 'hold' });
    await sandbox.waitForNpmCalls(1);
    const second = sandbox.run(['session-start'], { STUB_NPM_MODE: 'hold' });
    const launchers = [
      await sandbox.startToolLauncher(),
      await sandbox.startToolLauncher(),
    ];
    await sandbox.waitForLauncherWaiting(2);

    await sandbox.releaseNpm();
    await Promise.all([first, second]);
    for (const launcher of launchers) {
      launcher.closeInput();
      expect(await launcher.exit()).toEqual(started);
    }

    expect(await sandbox.npmCalls()).toHaveLength(1);
    expect(
      (await sandbox.hookCalls()).filter((call) => call === 'mcp'),
    ).toHaveLength(2);
  });

  it('ends promptly on SIGTERM while waiting and leaves no waiting process behind', async () => {
    const launcher = await sandbox.startToolLauncher({
      DASH_MCP_WAIT_SECONDS: '20',
    });
    await sandbox.waitForLauncherWaiting();

    launcher.signal('SIGTERM');

    expect(await launcher.exit(2000)).toEqual({ code: 143, signal: null });
    for (const pid of await sandbox.sleepPids()) {
      expect(() => process.kill(pid, 0)).toThrow();
    }
    expect(await sandbox.installLog()).toBe('');
  });
});

describe('dash-heartbeats tool launcher gives up when no install appears', () => {
  let sandbox: PluginLauncherSandbox;

  beforeEach(async () => {
    sandbox = new PluginLauncherSandbox();
    await sandbox.prepare();
  });

  afterEach(async () => {
    await sandbox.remove();
  });

  it('explains on stderr and in install.log, and prints nothing to stdout, when nothing was installed', async () => {
    const launcher = await sandbox.startToolLauncher(shortWait);

    expect(await launcher.exit()).toEqual(gaveUp);
    expect(launcher.stdout).toBe('');
    expect(launcher.stderr).toContain(notReady);
    expect(launcher.stderr).toContain('Reconnect in /mcp');
    expect(await sandbox.installLog()).toContain(launcher.stderr.trim());
    expect(await sandbox.hookCalls()).toEqual([]);
  });

  it.each([
    ['a first install fails', undefined],
    ['an upgrade of a too-old install fails', '1.1.0'],
  ])(
    'keeps npm error text before its message and never runs the old install when %s',
    async (_case, installed) => {
      if (installed !== undefined) {
        await sandbox.installDashHooks(installed);
      }
      await sandbox.run(['session-start'], { STUB_NPM_MODE: 'fail' });
      const hookCallsBefore = await sandbox.hookCalls();

      const launcher = await sandbox.startToolLauncher(shortWait);

      expect(await launcher.exit()).toEqual(gaveUp);
      expect(launcher.stdout).toBe('');
      expect(await sandbox.hookCalls()).toEqual(hookCallsBefore);
      expect(await sandbox.installLog()).toMatch(
        new RegExp(`^npm error [^\\n]+\\n\\S+ dash-mcp: .*${notReady}`),
      );
    },
  );

  it.each(['CLAUDE_PLUGIN_ROOT', 'CLAUDE_PLUGIN_DATA'])(
    'fails with a message that both plugin variables must be set when %s is missing',
    async (variable) => {
      const launcher = await sandbox.startToolLauncher({
        [variable]: undefined,
      });

      expect(await launcher.exit()).toEqual(gaveUp);
      expect(launcher.stdout).toBe('');
      expect(launcher.stderr).toContain(
        'CLAUDE_PLUGIN_ROOT and CLAUDE_PLUGIN_DATA',
      );
      expect(await sandbox.hookCalls()).toEqual([]);
    },
  );
});

describe('dash-heartbeats tool launcher keeps its report while an install is still writing', () => {
  let sandbox: PluginLauncherSandbox;

  beforeEach(async () => {
    sandbox = new PluginLauncherSandbox();
    await sandbox.prepare();
  });

  afterEach(async () => {
    await sandbox.remove();
  });

  it('keeps the message in install.log when npm writes more after it', async () => {
    const hook = sandbox.run(['session-start'], { STUB_NPM_MODE: 'hold' });
    await sandbox.waitForNpmCalls(1);
    const launcher = await sandbox.startToolLauncher(shortWait);

    expect(await launcher.exit()).toEqual(gaveUp);
    await sandbox.releaseNpm();
    await hook;

    const log = await sandbox.installLog();
    expect(log).toContain(launcher.stderr.trim());
    expect(log).toContain('npm finished installing');
  });

  it('sends the output of a helper command to stderr, never stdout', async () => {
    await sandbox.installDashHooks('1.1.0');
    const noise = path.join(sandbox.directory, 'noise.cjs');
    await writeFile(noise, "process.stdout.write('noise from node\\n');");

    const launcher = await sandbox.startToolLauncher({
      ...shortWait,
      NODE_OPTIONS: `--require=${noise}`,
    });

    expect(await launcher.exit()).toEqual(gaveUp);
    expect(launcher.stdout).toBe('');
    expect(launcher.stderr).toContain('noise from node');
  });
});

describe('dash-heartbeats launcher survives an install.log it cannot write', () => {
  let sandbox: PluginLauncherSandbox;

  beforeEach(async () => {
    sandbox = new PluginLauncherSandbox();
    await sandbox.prepare();
  });

  afterEach(async () => {
    await sandbox.remove();
  });

  it('keeps the existing install working and frees the install lock when install.log cannot be written', async () => {
    await sandbox.installDashHooks('1.1.0');
    await mkdir(path.join(sandbox.pluginData, 'install.log'));

    await sandbox.run(['session-start']);

    expect(await sandbox.hookCalls()).toEqual(['session-start']);
    expect(await sandbox.npmCalls()).toEqual([]);
    expect(
      await sandbox.exists(path.join(sandbox.pluginData, 'install.lock')),
    ).toBe(false);
  });
});

describe('dash-heartbeats tool launcher reads its wait setting', () => {
  let sandbox: PluginLauncherSandbox;

  beforeEach(async () => {
    sandbox = new PluginLauncherSandbox();
    await sandbox.prepare();
  });

  afterEach(async () => {
    await sandbox.remove();
  });

  it('falls back to the full wait when the setting is not a whole number from 0 to 25', async () => {
    const launcher = await sandbox.startToolLauncher({
      DASH_MCP_WAIT_SECONDS: '99',
    });
    await sandbox.waitForLauncherWaiting();
    launcher.signal('SIGTERM');

    expect(await launcher.exit()).toEqual({ code: 143, signal: null });
    expect(launcher.stderr).toBe('');
  });
});
