/* eslint-disable max-lines -- one file per source file, and the launcher scenarios share its sandbox */
import {
  mkdir,
  readFile,
  realpath,
  symlink,
  writeFile,
} from 'node:fs/promises';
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

    await sandbox.installLock.backdate(11);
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

describe('dash-heartbeats launcher makes a session start wait for an install that is running', () => {
  let sandbox: PluginLauncherSandbox;

  beforeEach(async () => {
    sandbox = new PluginLauncherSandbox();
    await sandbox.prepare();
  });

  afterEach(async () => {
    await sandbox.remove();
  });

  it('runs the pinned version after waiting for the install another hook started, with one npm call', async () => {
    await sandbox.installLegacy('1.6.1', '^1.3.0');
    await sandbox.run(['pre-tool-use'], { STUB_NPM_MODE: 'hold' });
    await sandbox.waitForNpmCalls(1);

    const session = sandbox.run(['session-start'], { STUB_NPM_MODE: 'hold' });
    await sandbox.sleeps.waitForHookWaiting();
    expect(await sandbox.hookCalls()).toEqual(['pre-tool-use']);

    await sandbox.releaseNpm();
    await session;

    expect(await sandbox.npmCalls()).toHaveLength(1);
    const invoked = await sandbox.invokedPaths();
    expect(invoked).toHaveLength(2);
    expect(invoked[1]).toContain('/installs/');
    expect(await sandbox.hookCalls()).toEqual([
      'pre-tool-use',
      'session-start',
    ]);
  });

  it('stops waiting after the lock wait limit and runs the install it has, starting no install of its own', async () => {
    await sandbox.installDashHooks('1.1.0');
    await sandbox.run(['pre-tool-use'], { STUB_NPM_MODE: 'hold' });
    await sandbox.waitForNpmCalls(1);

    await sandbox.run(['session-start'], { DASH_HOOKS_LOCK_WAIT_SECONDS: '1' });

    expect(await sandbox.npmCalls()).toHaveLength(1);
    expect(await sandbox.hookCalls()).toEqual([
      'pre-tool-use',
      'session-start',
    ]);
    expect(await sandbox.invokedPaths()).toEqual([
      expect.stringContaining(sandbox.seedInstall),
      expect.stringContaining(sandbox.seedInstall),
    ]);
  });
});

describe('dash-heartbeats launcher keeps a session start inside its time limit after waiting for a failed install', () => {
  let sandbox: PluginLauncherSandbox;

  beforeEach(async () => {
    sandbox = new PluginLauncherSandbox();
    await sandbox.prepare();
  });

  afterEach(async () => {
    await sandbox.remove();
  });

  it('starts the install that is still needed in the background and carries on, when the install it waited for failed', async () => {
    await sandbox.installDashHooks('1.1.0');
    await sandbox.run(['pre-tool-use'], { STUB_NPM_MODE: 'holdfail' });
    await sandbox.waitForNpmCalls(1);
    const secondRelease = path.join(sandbox.directory, 'release-second');

    try {
      const session = sandbox.run(['session-start'], {
        STUB_NPM_MODE: 'hold',
        STUB_RELEASE: secondRelease,
        DASH_HOOKS_LOCK_WAIT_SECONDS: '60',
      });
      await sandbox.sleeps.waitForHookWaiting();
      await sandbox.releaseNpm();
      await session;

      await sandbox.waitForNpmCalls(2);
      expect(await sandbox.installLock.exists()).toBe(true);
      expect(await sandbox.hookCalls()).toEqual([
        'pre-tool-use',
        'session-start',
      ]);
      expect(await sandbox.invokedPaths()).toEqual([
        expect.stringContaining(sandbox.seedInstall),
        expect.stringContaining(sandbox.seedInstall),
      ]);
    } finally {
      await writeFile(secondRelease, '');
    }
    await sandbox.settle();
    expect(await sandbox.installedVersion(await sandbox.currentInstall())).toBe(
      await sandbox.pinnedVersion(),
    );
  });
});

describe('dash-heartbeats launcher takes over locks that are no longer held, and never makes other hooks wait', () => {
  let sandbox: PluginLauncherSandbox;

  beforeEach(async () => {
    sandbox = new PluginLauncherSandbox();
    await sandbox.prepare();
  });

  afterEach(async () => {
    await sandbox.remove();
  });

  it('takes over a lock whose holder has died and installs at once', async () => {
    await sandbox.installDashHooks('1.1.0');
    await sandbox.installLock.leaveHeldByDeadProcess();

    await sandbox.run(['session-start']);

    expect(await sandbox.npmCalls()).toHaveLength(1);
    expect(await sandbox.stagingEntries()).toEqual([]);
    expect(await sandbox.installedVersion(await sandbox.currentInstall())).toBe(
      await sandbox.pinnedVersion(),
    );
    expect(await sandbox.installLock.exists()).toBe(false);
  });

  it('makes no wait and no npm call when the install already meets the pin', async () => {
    await sandbox.installDashHooks(await sandbox.pinnedVersion());
    await sandbox.stampAged(0);
    await sandbox.installLock.leaveWithoutOwner();

    await sandbox.run(['session-start']);

    expect(await sandbox.npmCalls()).toEqual([]);
    expect(await sandbox.hookCalls()).toEqual(['session-start']);
  });

  it('starts no wait for the hooks that check the pin, which carry on while an install runs', async () => {
    await sandbox.installLegacy('1.6.1', '^1.3.0');
    await sandbox.installLock.leaveWithoutOwner();

    await sandbox.run(['pre-tool-use']);

    expect(await sandbox.hookCalls()).toEqual(['pre-tool-use']);
    expect(await sandbox.npmCalls()).toEqual([]);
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

describe('dash-heartbeats launcher uses an install shipped inside the plugin folder', () => {
  let sandbox: PluginLauncherSandbox;

  beforeEach(async () => {
    sandbox = new PluginLauncherSandbox();
    await sandbox.prepare();
  });

  afterEach(async () => {
    await sandbox.remove();
  });

  it.each(['session-start', 'session-end'])(
    'runs %s from it, with no install and no refresh',
    async (event) => {
      const root = await sandbox.installInPluginRoot(
        await sandbox.pinnedVersion(),
      );

      await sandbox.run([event]);
      await sandbox.settle();

      expect(await sandbox.invokedPaths()).toEqual([
        path.join(root, 'node_modules', '.bin', 'dash-hooks'),
      ]);
      expect(await sandbox.npmCalls()).toEqual([]);
      expect(await sandbox.installEntries()).toEqual([]);
    },
  );

  it('starts no install even when it is below the pin', async () => {
    await sandbox.installInPluginRoot('1.1.0');

    await sandbox.run(['session-start']);
    await sandbox.run(['session-end']);
    await sandbox.settle();

    expect(await sandbox.npmCalls()).toEqual([]);
    expect(await sandbox.hookCalls()).toEqual(['session-start', 'session-end']);
  });

  it('prefers an install in the data directory', async () => {
    await sandbox.installInPluginRoot(await sandbox.pinnedVersion());
    await sandbox.installDashHooks(await sandbox.pinnedVersion());

    await sandbox.run(['session-end']);

    expect(await sandbox.invokedPaths()).toEqual([
      path.join(await sandbox.currentInstall(), 'node_modules/.bin/dash-hooks'),
    ]);
  });
});

describe('dash-heartbeats bin/dash-hooks finds an install shipped inside the plugin folder', () => {
  let sandbox: PluginLauncherSandbox;

  beforeEach(async () => {
    sandbox = new PluginLauncherSandbox();
    await sandbox.prepare();
  });

  afterEach(async () => {
    await sandbox.remove();
  });

  it('is what bin/dash-hooks runs, whatever the Claude config directory', async () => {
    const root = await sandbox.installInPluginRoot(
      await sandbox.pinnedVersion(),
    );

    await sandbox.runBinShim(['away'], path.join(sandbox.directory, 'a-run'));
    await sandbox.runBinShim(['away'], path.join(sandbox.directory, 'another'));

    const shipped = path.join(root, 'node_modules', '.bin', 'dash-hooks');
    expect(await sandbox.invokedPaths()).toEqual([shipped, shipped]);
  });

  it('gives way in bin/dash-hooks to an install in the config directory', async () => {
    await sandbox.installInPluginRoot(await sandbox.pinnedVersion());
    const config = path.join(sandbox.directory, 'config');
    const data = path.join(config, 'plugins/data/dash-heartbeats-other');
    await mkdir(path.join(data, 'node_modules', '.bin'), { recursive: true });
    await symlink(
      sandbox.hooksTemplate,
      path.join(data, 'node_modules', '.bin', 'dash-hooks'),
    );

    await sandbox.runBinShim(['away'], config);

    expect(await sandbox.invokedPaths()).toEqual([
      path.join(data, 'node_modules', '.bin', 'dash-hooks'),
    ]);
  });
});
