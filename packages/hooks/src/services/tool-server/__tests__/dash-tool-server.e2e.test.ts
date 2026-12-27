import { mkdir, stat, writeFile } from 'node:fs/promises';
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
const started = { code: 0, signal: null };
const gaveUp = { code: 1, signal: null };
const message = '{"id":1,"text":"first message"}\n';

describe('dash-heartbeats tool launcher installs dash-hooks when no install is running', () => {
  it.each([
    ['an install below the pin', '1.1.0'],
    ['no install at all', undefined],
  ])(
    'installs the pinned version and serves the tools with %s, with no hook run',
    async (_case, installed) => {
      if (installed !== undefined) {
        await sandbox.installDashHooks(installed);
      }

      const launcher = await sandbox.startToolLauncher();
      launcher.write(message);
      launcher.closeInput();

      expect(await launcher.exit()).toEqual(started);
      expect(launcher.stdout).toBe(message);
      expect(await sandbox.npmCalls()).toHaveLength(1);
      expect(await sandbox.hookCalls()).toEqual(['mcp']);
      expect(
        await sandbox.installedVersion(await sandbox.currentInstall()),
      ).toBe(await sandbox.pinnedVersion());
      expect(await sandbox.invokedPaths()).toEqual([
        path.join(
          await sandbox.currentInstall(),
          'node_modules',
          '.bin',
          'dash-hooks',
        ),
      ]);
    },
  );

  it('releases the install lock and leaves no staging folder once the server is running', async () => {
    const launcher = await sandbox.startToolLauncher();
    await sandbox.serverStart();

    expect(await sandbox.installLock.exists()).toBe(false);
    expect(await sandbox.stagingEntries()).toEqual([]);
    launcher.closeInput();
    expect(await launcher.exit()).toEqual(started);
  });

  it('installs although a hook tried to install a few minutes ago, because a Reconnect is a person asking', async () => {
    await mkdir(sandbox.pluginData, { recursive: true });
    await writeFile(path.join(sandbox.pluginData, 'pin-install.attempt'), '');

    const launcher = await sandbox.startToolLauncher();
    launcher.closeInput();

    expect(await launcher.exit()).toEqual(started);
    expect(await sandbox.npmCalls()).toHaveLength(1);
  });

  it('leaves the hooks retry limit alone, so it neither starts nor refreshes the retry window', async () => {
    const launcher = await sandbox.startToolLauncher();
    launcher.closeInput();

    expect(await launcher.exit()).toEqual(started);
    await expect(
      stat(path.join(sandbox.pluginData, 'pin-install.attempt')),
    ).rejects.toThrow();
  });
});

describe('dash-heartbeats tool launcher keeps its install away from the server pipes', () => {
  it('ends with its pipes closed and the install still running when the wait runs out', async () => {
    const launcher = await sandbox.startToolLauncher({
      ...shortWait,
      STUB_NPM_MODE: 'hold',
    });

    expect(await launcher.exit()).toEqual(gaveUp);
    expect(launcher.stdout).toBe('');
    await sandbox.waitForNpmCalls(1);
    expect(await sandbox.npmCalls()).toHaveLength(1);
    expect(await sandbox.installLock.exists()).toBe(true);
  });

  it('keeps npm from reading the client input and npm output out of stdout and stderr', async () => {
    const launcher = await sandbox.startToolLauncher({
      STUB_NPM_READS_STDIN: '1',
    });
    launcher.write(message);
    launcher.closeInput();

    expect(await launcher.exit()).toEqual(started);
    expect(launcher.stdout).toBe(message);
    expect(launcher.stderr).toBe('');
    expect(await sandbox.installLog()).toContain('npm finished installing');
  });
});

describe('dash-heartbeats tool launcher reports a failed install and lets Reconnect try again', () => {
  it('exits 1 without using its whole wait, naming the log and the next step', async () => {
    const launcher = await sandbox.startToolLauncher({
      STUB_NPM_MODE: 'fail',
    });

    expect(await launcher.exit()).toEqual(gaveUp);
    expect(launcher.stdout).toBe('');
    expect(launcher.stderr).toContain('install failed or was not ready');
    expect(launcher.stderr).toContain(
      path.join(sandbox.pluginData, 'install.log'),
    );
    expect(launcher.stderr).toContain('Reconnect in /mcp');
    expect(await sandbox.installLock.exists()).toBe(false);
    expect(await sandbox.stagingEntries()).toEqual([]);
  });

  it('serves the tools on the next start once npm works again', async () => {
    const failed = await sandbox.startToolLauncher({ STUB_NPM_MODE: 'fail' });
    expect(await failed.exit()).toEqual(gaveUp);

    const retry = await sandbox.startToolLauncher();
    retry.write(message);
    retry.closeInput();

    expect(await retry.exit()).toEqual(started);
    expect(retry.stdout).toBe(message);
    expect(await sandbox.npmCalls()).toHaveLength(2);
  });
});

describe('dash-heartbeats tool launcher is stopped during its install', () => {
  it('lets the install finish by itself when Claude Code stops the server with SIGTERM', async () => {
    const launcher = await sandbox.startToolLauncher({
      STUB_NPM_MODE: 'hold',
    });
    await sandbox.waitForNpmCalls(1);

    launcher.signal('SIGTERM');
    expect(await launcher.exit()).toEqual({ code: 143, signal: null });
    await sandbox.releaseNpm();
    await sandbox.settle();

    expect(await sandbox.installedVersion(await sandbox.currentInstall())).toBe(
      await sandbox.pinnedVersion(),
    );
    expect(await sandbox.stagingEntries()).toEqual([]);
    expect(await sandbox.hookCalls()).toEqual([]);
  });

  it('lets the install finish by itself when Claude Code kills the server with SIGKILL', async () => {
    const launcher = await sandbox.startToolLauncher({
      STUB_NPM_MODE: 'hold',
    });
    await sandbox.waitForNpmCalls(1);

    launcher.kill();
    await sandbox.releaseNpm();
    await sandbox.settle();

    expect(await sandbox.installedVersion(await sandbox.currentInstall())).toBe(
      await sandbox.pinnedVersion(),
    );
    expect(await sandbox.stagingEntries()).toEqual([]);
  });

  it('removes its lock and staging folder, and makes nothing current, when the install itself is stopped', async () => {
    const launcher = await sandbox.startToolLauncher({
      STUB_NPM_MODE: 'hold',
    });
    await sandbox.waitForNpmCalls(1);
    const installer = await sandbox.installLock.waitForOwnerOtherThan(
      launcher.pid ?? 0,
    );

    process.kill(installer, 'SIGTERM');
    await sandbox.releaseNpm();
    await sandbox.settle();

    expect(await sandbox.stagingEntries()).toEqual([]);
    expect(await sandbox.exists(sandbox.current)).toBe(false);
    expect(await sandbox.installEntries()).toEqual([]);
  });
});

describe('dash-heartbeats tool launcher does not let a lock left by a stopped install block the next one', () => {
  it('does not let an install that was killed outright block the next one, and removes its staging folder', async () => {
    const killed = await sandbox.startToolLauncher({ STUB_NPM_MODE: 'kill' });
    expect(await killed.exit()).toEqual(gaveUp);
    expect(await sandbox.stagingEntries()).toHaveLength(1);
    expect(await sandbox.exists(sandbox.current)).toBe(false);

    const retry = await sandbox.startToolLauncher();
    retry.write(message);
    retry.closeInput();

    expect(await retry.exit()).toEqual(started);
    expect(retry.stdout).toBe(message);
    expect(await sandbox.stagingEntries()).toEqual([]);
    expect(await sandbox.installLock.exists()).toBe(false);
  });

  it('takes over a lock whose holder is dead and removes the staging folder it left', async () => {
    await sandbox.installLock.leaveHeldByDeadProcess();

    const launcher = await sandbox.startToolLauncher();
    launcher.closeInput();

    expect(await launcher.exit()).toEqual(started);
    expect(await sandbox.npmCalls()).toHaveLength(1);
    expect(await sandbox.stagingEntries()).toEqual([]);
  });

  it('takes over a lock older than ten minutes although the process it names is alive', async () => {
    await sandbox.installLock.leaveHeldByLiveProcess();
    await sandbox.installLock.backdate(11);

    const launcher = await sandbox.startToolLauncher();
    launcher.closeInput();

    expect(await launcher.exit()).toEqual(started);
    expect(await sandbox.npmCalls()).toHaveLength(1);
    expect(await sandbox.installLock.exists()).toBe(false);
  });

  it('keeps waiting behind a lock taken by an older plugin version, which names no holder, until it is ten minutes old', async () => {
    await sandbox.installLock.leaveWithoutOwner();
    const waiting = await sandbox.startToolLauncher(shortWait);
    expect(await waiting.exit()).toEqual(gaveUp);
    expect(await sandbox.npmCalls()).toEqual([]);

    await sandbox.installLock.backdate(11);
    const launcher = await sandbox.startToolLauncher();
    launcher.closeInput();

    expect(await launcher.exit()).toEqual(started);
    expect(await sandbox.npmCalls()).toHaveLength(1);
  });
});

describe('dash-heartbeats tool launcher and the SessionStart hook start together', () => {
  it('has the hook wait for the launcher install, run the pinned version and make one npm call, when the launcher starts first', async () => {
    const launcher = await sandbox.startToolLauncher({
      STUB_NPM_MODE: 'hold',
    });
    await sandbox.waitForNpmCalls(1);
    await sandbox.installDashHooks('1.1.0');
    const hook = sandbox.run(['session-start'], { STUB_NPM_MODE: 'hold' });
    await sandbox.sleeps.waitForHookWaiting();

    await sandbox.releaseNpm();
    await hook;
    launcher.closeInput();

    expect(await launcher.exit()).toEqual(started);
    expect(await sandbox.npmCalls()).toHaveLength(1);
    const invoked = await sandbox.invokedPaths();
    expect(invoked).toHaveLength(2);
    expect(invoked.join('\n')).not.toContain(sandbox.seedInstall);
    expect(await sandbox.hookCalls()).toEqual(
      expect.arrayContaining(['session-start', 'mcp']),
    );
  });

  it('has the launcher wait for the hook install and make one npm call, when the hook starts first', async () => {
    const hook = sandbox.run(['session-start'], { STUB_NPM_MODE: 'hold' });
    await sandbox.waitForNpmCalls(1);
    const launcher = await sandbox.startToolLauncher({
      STUB_NPM_MODE: 'hold',
    });
    await sandbox.sleeps.waitForLaunchersWaiting();

    await sandbox.releaseNpm();
    await hook;
    launcher.closeInput();

    expect(await launcher.exit()).toEqual(started);
    expect(await sandbox.npmCalls()).toHaveLength(1);
    expect(await sandbox.invokedPaths()).toHaveLength(2);
  });

  it('ends with the hook running the pinned version and one npm call when both start at the same moment', async () => {
    const launcher = await sandbox.startToolLauncher({
      STUB_NPM_MODE: 'hold',
    });
    const hook = sandbox.run(['session-start'], { STUB_NPM_MODE: 'hold' });
    await sandbox.waitForNpmCalls(1);

    await sandbox.releaseNpm();
    await hook;
    launcher.closeInput();

    expect(await launcher.exit()).toEqual(started);
    expect(await sandbox.npmCalls()).toHaveLength(1);
    const hookPaths = await sandbox.invokedPaths();
    expect(hookPaths).toHaveLength(2);
    expect(hookPaths.join('\n')).toContain('/installs/');
  });
});
