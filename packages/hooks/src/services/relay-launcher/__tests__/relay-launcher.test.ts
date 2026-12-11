import { writeFile } from 'node:fs/promises';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ScratchState } from '#src/__tests__/support/scratch-state.js';
import { RelayLauncher } from '#src/services/relay-launcher/relay-launcher.js';

let state: ScratchState;

beforeEach(() => {
  state = new ScratchState();
});

afterEach(async () => {
  await state.remove();
});

describe('RelayLauncher', () => {
  const launch = () =>
    RelayLauncher.startIfNeeded({
      config: state.config,
      relayConfig: state.relayConfig('http://127.0.0.1:1'),
      executable: process.execPath,
      args: ['-e', '0'],
    });

  it('starts no relay while another live process, such as the bench daemon, holds relay.pid', async () => {
    await writeFile(state.config.relayPidPath, String(process.ppid));

    expect(launch()).toBe('running');
  });

  it('starts a relay when no process holds relay.pid', () => {
    expect(launch()).toBe('started');
  });

  it('starts no relay while the bench daemon service is installed, even with no daemon running', async () => {
    await state.installBenchService();

    expect(launch()).toBe('deferred');
  });

  it('starts a relay again once the bench daemon service is uninstalled', async () => {
    await state.installBenchService();
    await state.uninstallBenchService();

    expect(launch()).toBe('started');
  });
});

describe('RelayLauncher.canDeliver', () => {
  it('cannot deliver with no relay configuration and no bench daemon', () => {
    expect(
      RelayLauncher.canDeliver({
        config: state.config,
        relayConfig: undefined,
      }),
    ).toBe(false);
  });

  it('delivers through the bench daemon when this package has no relay configuration', async () => {
    await state.installBenchService();

    expect(
      RelayLauncher.canDeliver({
        config: state.config,
        relayConfig: undefined,
      }),
    ).toBe(true);
  });
});
