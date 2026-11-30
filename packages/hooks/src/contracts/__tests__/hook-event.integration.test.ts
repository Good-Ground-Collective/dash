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
    expect(calls[0]).toMatch(/^npm update /);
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
      expect.stringMatching(/^npm update /),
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

    await sandbox.run(['session-start'], { STUB_NPM_EXIT: '1' });

    expect(await sandbox.npmCalls()).toHaveLength(1);
    expect(await sandbox.hookCalls()).toEqual(['session-start']);
  });

  it('keeps the existing install working when the background refresh fails', async () => {
    await sandbox.installDashHooks(await sandbox.pinnedVersion());
    await sandbox.stampAged(oneDay + 60);

    await sandbox.run(['session-start'], { STUB_NPM_EXIT: '1' });
    await sandbox.settle();
    await sandbox.run(['session-end'], { STUB_NPM_EXIT: '1' });

    expect(await sandbox.hookCalls()).toEqual(['session-start', 'session-end']);
  });
});
