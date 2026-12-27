import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { PluginLauncherSandbox } from '#src/__tests__/support/plugin-launcher-sandbox.js';

let sandbox: PluginLauncherSandbox;

beforeEach(async () => {
  sandbox = new PluginLauncherSandbox();
  await sandbox.prepare();
});

afterEach(async () => {
  await sandbox.remove();
});

const shortWait = { DASH_MCP_WAIT_SECONDS: '1' };
const notReady = "the plugin's dash-hooks install failed or was not ready";
const started = { code: 0, signal: null };
const gaveUp = { code: 1, signal: null };

describe('dash-heartbeats tool launcher starts the server from an install that meets the pin', () => {
  beforeEach(async () => {
    await sandbox.installDashHooks(await sandbox.pinnedVersion());
  });

  it('runs dash-hooks mcp at once, with no install and nothing logged', async () => {
    const launcher = await sandbox.startToolLauncher();
    launcher.closeInput();

    expect(await launcher.exit()).toEqual(started);
    expect(await sandbox.hookCalls()).toEqual(['mcp']);
    expect(await sandbox.npmCalls()).toEqual([]);
    expect(await sandbox.installLog()).toBe('');
    expect(await sandbox.installEntries()).toEqual([sandbox.seedInstall]);
    expect(await sandbox.installLock.exists()).toBe(false);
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

describe('dash-heartbeats tool launcher starts the server from an install shipped inside the plugin folder', () => {
  it('runs it at once, with an empty data directory and no install', async () => {
    const root = await sandbox.installInPluginRoot(
      await sandbox.pinnedVersion(),
    );

    const launcher = await sandbox.startToolLauncher();
    launcher.closeInput();

    expect(await launcher.exit()).toEqual(started);
    expect(await sandbox.invokedPaths()).toEqual([
      path.join(root, 'node_modules', '.bin', 'dash-hooks'),
    ]);
    expect(await sandbox.npmCalls()).toEqual([]);
    expect(await sandbox.installEntries()).toEqual([]);
    expect(await sandbox.installLog()).toBe('');
  });
});

describe('dash-heartbeats tool launcher waits for an install that is running', () => {
  it('starts the server once a first install finishes, with the input it was already sent', async () => {
    const hook = sandbox.run(['session-start'], { STUB_NPM_MODE: 'hold' });
    await sandbox.waitForNpmCalls(1);
    const launcher = await sandbox.startToolLauncher();
    launcher.write('{"id":1}\n');
    await sandbox.sleeps.waitForLaunchersWaiting();

    expect(await sandbox.hookCalls()).toEqual([]);

    await sandbox.releaseNpm();
    await hook;
    launcher.closeInput();

    expect(await launcher.exit()).toEqual(started);
    expect(launcher.stdout).toBe('{"id":1}\n');
    expect(await sandbox.hookCalls()).toContain('mcp');
    expect(await sandbox.npmCalls()).toHaveLength(1);
  });

  it('never runs an install below the pin, and starts the new one when it lands', async () => {
    await sandbox.installDashHooks('1.1.0');
    const hook = sandbox.run(['session-start'], { STUB_NPM_MODE: 'hold' });
    await sandbox.waitForNpmCalls(1);
    const launcher = await sandbox.startToolLauncher();
    await sandbox.sleeps.waitForLaunchersWaiting();

    expect(await sandbox.invokedPaths()).toEqual([]);

    await sandbox.releaseNpm();
    await hook;
    launcher.closeInput();

    expect(await launcher.exit()).toEqual(started);
    const invoked = await sandbox.invokedPaths();
    expect(invoked).toHaveLength(2);
    expect(invoked.join('\n')).not.toContain(sandbox.seedInstall);
    expect(await sandbox.npmCalls()).toHaveLength(1);
  });
});

describe('dash-heartbeats tool launcher shares one install between sessions and stops on request', () => {
  it('lets two sessions that start together make one npm call and both start their servers', async () => {
    const first = sandbox.run(['session-start'], { STUB_NPM_MODE: 'hold' });
    await sandbox.waitForNpmCalls(1);
    const second = sandbox.run(['session-start'], { STUB_NPM_MODE: 'hold' });
    const launchers = [
      await sandbox.startToolLauncher(),
      await sandbox.startToolLauncher(),
    ];
    await sandbox.sleeps.waitForLaunchersWaiting(2);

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
    void sandbox.run(['session-start'], { STUB_NPM_MODE: 'hold' });
    await sandbox.waitForNpmCalls(1);
    const launcher = await sandbox.startToolLauncher({
      DASH_MCP_WAIT_SECONDS: '20',
    });
    await sandbox.sleeps.waitForLaunchersWaiting();

    launcher.signal('SIGTERM');

    expect(await launcher.exit(2000)).toEqual({ code: 143, signal: null });
    for (const pid of await sandbox.sleeps.launcherSleepPids()) {
      expect(() => process.kill(pid, 0)).toThrow();
    }
    expect(await sandbox.installLog()).toBe('');
  });
});

describe('dash-heartbeats tool launcher gives up when no install appears', () => {
  it('explains on stderr and in install.log, and prints nothing to stdout, when the install it waits for does not finish', async () => {
    void sandbox.run(['session-start'], { STUB_NPM_MODE: 'hold' });
    await sandbox.waitForNpmCalls(1);
    const launcher = await sandbox.startToolLauncher(shortWait);

    expect(await launcher.exit()).toEqual(gaveUp);
    expect(launcher.stdout).toBe('');
    expect(launcher.stderr).toContain(notReady);
    expect(launcher.stderr).toContain('install.log');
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

      const launcher = await sandbox.startToolLauncher({
        STUB_NPM_MODE: 'fail',
      });

      expect(await launcher.exit()).toEqual(gaveUp);
      expect(launcher.stdout).toBe('');
      expect(await sandbox.hookCalls()).toEqual([]);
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
});

describe('dash-heartbeats tool launcher checks an install against the pin', () => {
  it('starts Node once for an install below the pin that stays in place', async () => {
    await sandbox.installDashHooks('1.1.0');
    void sandbox.run(['session-start'], { STUB_NPM_MODE: 'hold' });
    await sandbox.waitForNpmCalls(1);
    const starts = path.join(sandbox.directory, 'node-starts.txt');
    const counter = path.join(sandbox.directory, 'count.cjs');
    await writeFile(
      counter,
      `require('node:fs').appendFileSync(${JSON.stringify(starts)}, 'start\\n');`,
    );

    const launcher = await sandbox.startToolLauncher({
      DASH_MCP_WAIT_SECONDS: '20',
      NODE_OPTIONS: `--require=${counter}`,
    });
    await sandbox.sleeps.waitForLauncherPolls(4);
    launcher.signal('SIGTERM');
    await launcher.exit();

    expect(await readFile(starts, 'utf8')).toBe('start\n');
  });

  it('sends the output of a helper command to stderr, never stdout', async () => {
    await sandbox.installDashHooks('1.1.0');
    void sandbox.run(['session-start'], { STUB_NPM_MODE: 'hold' });
    await sandbox.waitForNpmCalls(1);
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

describe('dash-heartbeats tool launcher reads its wait setting', () => {
  it('keeps waiting when the wait setting is not a number', async () => {
    void sandbox.run(['session-start'], { STUB_NPM_MODE: 'hold' });
    await sandbox.waitForNpmCalls(1);
    const launcher = await sandbox.startToolLauncher({
      DASH_MCP_WAIT_SECONDS: 'soon',
    });
    await sandbox.sleeps.waitForLaunchersWaiting();
    launcher.signal('SIGTERM');

    expect(await launcher.exit()).toEqual({ code: 143, signal: null });
    expect(launcher.stderr).toBe('');
  });
});

describe('dash-heartbeats tool launcher rejects a plugin data folder it cannot use', () => {
  it('names the configured path on stderr when it is a regular file', async () => {
    const file = path.join(sandbox.directory, 'not-a-folder');
    await writeFile(file, '');

    const launcher = await sandbox.startToolLauncher({
      CLAUDE_PLUGIN_DATA: file,
    });

    expect(await launcher.exit()).toEqual(gaveUp);
    expect(launcher.stdout).toBe('');
    expect(launcher.stderr).toContain(file);
  });
});
