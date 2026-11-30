import { execFileSync } from 'node:child_process';
import { writeFile } from 'node:fs/promises';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ScratchState } from '#src/__tests__/support/scratch-state.js';
import { RelayTakeover } from '#src/services/relay-takeover/relay-takeover.js';

let state: ScratchState;

beforeEach(() => {
  state = new ScratchState();
});

afterEach(async () => {
  await state.remove();
});

describe('RelayTakeover', () => {
  it('is not requested when nothing was written', () => {
    expect(RelayTakeover.isRequested(state.config.relayTakeoverPath)).toBe(
      false,
    );
  });

  it('is requested by another live process', async () => {
    await writeFile(state.config.relayTakeoverPath, String(process.ppid));

    expect(RelayTakeover.isRequested(state.config.relayTakeoverPath)).toBe(
      true,
    );
  });

  it('ignores a request this process wrote itself', async () => {
    await writeFile(state.config.relayTakeoverPath, String(process.pid));

    expect(RelayTakeover.isRequested(state.config.relayTakeoverPath)).toBe(
      false,
    );
  });

  it('ignores a request from a process that has exited', async () => {
    const deadPid = Number(
      execFileSync(process.execPath, ['-p', 'process.pid']).toString().trim(),
    );
    await writeFile(state.config.relayTakeoverPath, String(deadPid));

    expect(RelayTakeover.isRequested(state.config.relayTakeoverPath)).toBe(
      false,
    );
  });
});
