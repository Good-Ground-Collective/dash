import { realpath } from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { PluginLauncherSandbox } from '#src/__tests__/support/plugin-launcher-sandbox.js';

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
    await sandbox.installDashHooks(await sandbox.pinnedVersion());
    await sandbox.stampAged(oneDay + 60);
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

  it('makes no npm call for events other than session start', async () => {
    await sandbox.installDashHooks('1.1.0');

    await sandbox.run(['session-end']);

    expect(await sandbox.npmCalls()).toEqual([]);
    expect(await sandbox.hookCalls()).toEqual(['session-end']);
  });

  it('keeps the existing install working when the reinstall fails', async () => {
    await sandbox.installDashHooks('1.1.0');

    await sandbox.run(['session-start'], { STUB_NPM_MODE: 'fail' });

    expect(await sandbox.npmCalls()).toHaveLength(1);
    expect(await sandbox.hookCalls()).toEqual(['session-start']);
  });

  it('keeps the existing install working when the background refresh fails', async () => {
    await sandbox.installDashHooks(await sandbox.pinnedVersion());
    await sandbox.stampAged(oneDay + 60);

    await sandbox.run(['session-start'], { STUB_NPM_MODE: 'fail' });
    await sandbox.settle();
    await sandbox.run(['session-end'], { STUB_NPM_MODE: 'fail' });

    expect(await sandbox.hookCalls()).toEqual(['session-start', 'session-end']);
  });
});

describe('dash-heartbeats launcher swaps installs in atomically', () => {
  let sandbox: PluginLauncherSandbox;
  const seed = 'seed-0';

  beforeEach(async () => {
    sandbox = new PluginLauncherSandbox();
    await sandbox.prepare();
  });

  afterEach(async () => {
    await sandbox.remove();
  });

  async function installDue(layout?: 'flat' | 'staged'): Promise<void> {
    await sandbox.installDashHooks(await sandbox.pinnedVersion(), layout);
    await sandbox.stampAged(oneDay + 60);
  }

  it('swaps the refreshed install in and removes the one it replaced', async () => {
    await installDue();

    await sandbox.run(['session-start'], { DASH_HOOKS_RETIRE_MINUTES: '0' });
    await sandbox.settle();

    const entries = await sandbox.installEntries();
    expect(entries).toHaveLength(1);
    expect(entries).not.toContain(seed);
    expect(await sandbox.currentInstall()).toBe(
      await realpath(path.join(sandbox.installs, entries[0] ?? '')),
    );
    expect(await sandbox.installedVersion(sandbox.current)).toBe(
      await sandbox.pinnedVersion(),
    );
  });

  it('runs hooks from the complete install while a refresh is in progress', async () => {
    await installDue();

    await sandbox.run(['session-start'], { STUB_NPM_MODE: 'hold' });
    await sandbox.waitForNpmCalls(1);
    await sandbox.run(['session-end']);

    const seedInstall = path.join(await realpath(sandbox.installs), seed);
    expect(await sandbox.currentInstall()).toBe(seedInstall);
    expect((await sandbox.stagingEntries()).length).toBe(1);
    expect(await sandbox.invokedPaths()).toEqual([
      path.join(seedInstall, 'node_modules', '.bin', 'dash-hooks'),
      path.join(seedInstall, 'node_modules', '.bin', 'dash-hooks'),
    ]);

    await sandbox.releaseNpm();
    await sandbox.settle();
    await sandbox.run(['session-end']);

    const invoked = await sandbox.invokedPaths();
    expect(invoked.at(-1)).not.toContain(seed);
    expect(invoked.at(-1)).not.toContain('/current/');
    expect(invoked.at(-1)).toContain(await sandbox.currentInstall());
  });
});

describe('dash-heartbeats launcher retires replaced installs', () => {
  let sandbox: PluginLauncherSandbox;
  const seed = 'seed-0';

  beforeEach(async () => {
    sandbox = new PluginLauncherSandbox();
    await sandbox.prepare();
  });

  afterEach(async () => {
    await sandbox.remove();
  });

  async function installDue(layout?: 'flat' | 'staged'): Promise<void> {
    await sandbox.installDashHooks(await sandbox.pinnedVersion(), layout);
    await sandbox.stampAged(oneDay + 60);
  }

  it('keeps the replaced install for running relays until the retirement period passes', async () => {
    await installDue();

    await sandbox.run(['session-start']);
    await sandbox.settle();

    const seedDirectory = path.join(sandbox.installs, seed);
    expect(await sandbox.installEntries()).toHaveLength(2);
    expect(
      await sandbox.exists(
        path.join(seedDirectory, 'node_modules', '.bin', 'dash-hooks'),
      ),
    ).toBe(true);

    await sandbox.backdate(seedDirectory, oneDay + 60);
    await sandbox.stampAged(oneDay + 60);
    await sandbox.run(['session-start']);
    await sandbox.settle();

    expect(await sandbox.installEntries()).not.toContain(seed);
    expect(await sandbox.installEntries()).toHaveLength(2);
  });
});

describe('dash-heartbeats launcher leaves the previous install in use when a refresh does not finish', () => {
  let sandbox: PluginLauncherSandbox;
  const seed = 'seed-0';

  beforeEach(async () => {
    sandbox = new PluginLauncherSandbox();
    await sandbox.prepare();
  });

  afterEach(async () => {
    await sandbox.remove();
  });

  async function installDue(layout?: 'flat' | 'staged'): Promise<void> {
    await sandbox.installDashHooks(await sandbox.pinnedVersion(), layout);
    await sandbox.stampAged(oneDay + 60);
  }

  it.each(['fail', 'partial'] as const)(
    'leaves the previous install in use and cleans up when the refresh ends as %s',
    async (mode) => {
      await installDue();

      await sandbox.run(['session-start'], { STUB_NPM_MODE: mode });
      await sandbox.settle();
      await sandbox.run(['session-end']);

      expect(await sandbox.installEntries()).toEqual([seed]);
      expect(await sandbox.currentInstall()).toBe(
        path.join(await realpath(sandbox.installs), seed),
      );
      expect(await sandbox.hookCalls()).toEqual([
        'session-start',
        'session-end',
      ]);
    },
  );

  it('leaves the previous install in use when the refresh is killed mid-run, and cleans up its debris on the next refresh', async () => {
    await installDue();

    await sandbox.run(['session-start'], { STUB_NPM_MODE: 'kill' });
    await sandbox.waitForNpmCalls(1);
    await sandbox.run(['session-end']);

    const debris = await sandbox.stagingEntries();
    expect(debris).toHaveLength(1);
    expect(await sandbox.installEntries()).toContain(seed);
    expect(await sandbox.currentInstall()).toBe(
      path.join(await realpath(sandbox.installs), seed),
    );
    expect(await sandbox.hookCalls()).toEqual(['session-start', 'session-end']);

    await sandbox.lockAged(11);
    await sandbox.stampAged(oneDay + 60);
    await sandbox.run(['session-start'], { DASH_HOOKS_RETIRE_MINUTES: '0' });
    await sandbox.settle();

    const entries = await sandbox.installEntries();
    expect(await sandbox.stagingEntries()).toEqual([]);
    expect(entries).toHaveLength(1);
    expect(entries).not.toContain(seed);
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

  async function installDue(layout?: 'flat' | 'staged'): Promise<void> {
    await sandbox.installDashHooks(await sandbox.pinnedVersion(), layout);
    await sandbox.stampAged(oneDay + 60);
  }

  it('keeps running hooks from a flat install until the staged one replaces it, then removes the flat files', async () => {
    await installDue('flat');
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

    await sandbox.backdate(
      path.join(sandbox.pluginData, 'node_modules'),
      oneDay + 60,
    );
    await sandbox.stampAged(oneDay + 60);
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
