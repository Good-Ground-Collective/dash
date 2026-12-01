import { rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ScratchState } from '#src/__tests__/support/scratch-state.js';
import { RelayPermission } from '#src/services/relay-permission/relay-permission.js';

let state: ScratchState;

beforeEach(() => {
  state = new ScratchState();
});

afterEach(async () => {
  await state.remove();
});

describe('RelayPermission', () => {
  it('lets the relay send on a machine without the bench daemon service', () => {
    expect(RelayPermission.mayRelay(state.config)).toBe(true);
  });

  it('stops the relay sending while the bench daemon service is installed', async () => {
    await state.installBenchService();

    expect(RelayPermission.mayRelay(state.config)).toBe(false);
  });

  it('lets the relay send again once the service is uninstalled', async () => {
    await state.installBenchService();
    await state.uninstallBenchService();

    expect(RelayPermission.mayRelay(state.config)).toBe(true);
  });

  it('lets the relay send when the service file the marker names is gone', async () => {
    await state.installBenchService();
    await rm(path.join(state.directory, 'bench-daemon.service'));

    expect(RelayPermission.mayRelay(state.config)).toBe(true);
  });

  it('lets the relay send when the marker cannot be read', async () => {
    await writeFile(state.config.benchServicePath, 'not json');

    expect(RelayPermission.mayRelay(state.config)).toBe(true);
  });
});
