import { mkdir, readFile } from 'node:fs/promises';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FakeIngest } from '#src/__tests__/support/fake-ingest.js';
import { FakeTimers } from '#src/__tests__/support/fake-timers.js';
import { ScratchState } from '#src/__tests__/support/scratch-state.js';
import { TestRelay } from '#src/__tests__/support/test-relay.js';
import { RelayHaltRecord } from '#src/services/relay-halt-record/relay-halt-record.js';

let state: ScratchState;
let ingest: FakeIngest;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] });
  state = new ScratchState();
  ingest = await FakeIngest.start();
  TestRelay.bind({ state, ingest });
});

afterEach(async () => {
  try {
    await FakeTimers.runUntil(TestRelay.settled());
  } finally {
    vi.restoreAllMocks();
    vi.useRealTimers();
    await ingest.stop();
    await state.remove();
  }
});

describe('OutboxHeartbeatRelay presence failures', () => {
  it.each([404, 500])(
    'logs a %i from presence once, leaves away.json alone and still exits idle',
    async (status) => {
      ingest.setAway(true);
      const running = TestRelay.start();
      await FakeTimers.fire(running, 2);
      const cacheBefore = await readFile(state.config.awayCachePath, 'utf8');
      ingest.presenceRoute.status = status;

      expect(await FakeTimers.runUntil(running)).toBe('drained');

      expect(await readFile(state.config.awayCachePath, 'utf8')).toBe(
        cacheBefore,
      );
      expect(
        (await state.relayLog()).match(/MissionControlUnavailableError/g),
      ).toHaveLength(1);
    },
  );

  it('delivers a heartbeat appended during the failure on the next pass, without backing off', async () => {
    ingest.presenceRoute.status = 500;
    const backoffSpy = TestRelay.spyOnBackoff();
    const running = TestRelay.start();
    await FakeTimers.fire(running, 2);

    await state.writeTurns(1);

    expect(await FakeTimers.runUntil(running)).toBe('drained');
    expect(ingest.seqs()).toEqual(TestRelay.seqsUpTo(2));
    expect(backoffSpy).not.toHaveBeenCalled();
  });

  it('logs a failure to write away.json once, without backing off, and still exits idle', async () => {
    await mkdir(state.config.awayCachePath, { recursive: true });
    const backoffSpy = TestRelay.spyOnBackoff();

    expect(await TestRelay.run()).toBe('drained');

    expect(
      (await state.relayLog()).match(/EISDIR|ENOTEMPTY|EEXIST|EPERM/g),
    ).toHaveLength(1);
    expect(backoffSpy).not.toHaveBeenCalled();
  });

  it.each([401, 403])('still halts on a %i from presence', async (status) => {
    ingest.presenceRoute.status = status;

    expect(await TestRelay.run()).toBe('halted');

    expect(
      RelayHaltRecord.isHalted(
        state.config.relayHaltPath,
        state.relayConfig(ingest.url).fingerprint,
      ),
    ).toBe(true);
  });
});
