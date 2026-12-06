import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FakeIngest } from '#src/__tests__/support/fake-ingest.js';
import { FakeTimers } from '#src/__tests__/support/fake-timers.js';
import { StopEnvelope } from '#src/__tests__/support/fake-stops/stop-envelope.js';
import { ScratchState } from '#src/__tests__/support/scratch-state.js';
import { TestRelay } from '#src/__tests__/support/test-relay.js';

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

describe('OutboxHeartbeatRelay stop requests', () => {
  it('writes a stop to the inbox with no question open, acknowledges it and then exits', async () => {
    const mailbox = await state.createSession('session-a');
    ingest.stopsRoute.stops = [StopEnvelope.for('session-a')];

    expect(await TestRelay.run()).toBe('drained');

    expect(await TestRelay.exists(mailbox.stopFile(StopEnvelope.ID))).toBe(
      true,
    );
    expect(ingest.stopsRoute.ackBatches).toEqual([[StopEnvelope.ID]]);
  });

  it.each([500, 404])(
    'still drains when the stops route answers %i and nothing else is pending',
    async (status) => {
      ingest.stopsRoute.status = status;

      expect(await TestRelay.run()).toBe('drained');

      expect(ingest.stopsRoute.polls).toBeGreaterThan(0);
      expect(await state.relayLog()).toContain('relay');
    },
  );

  it('backs the mailbox side off on a failing stops poll, then delivers once it recovers', async () => {
    const mailbox = await state.createSession('session-a');
    ingest.stopsRoute.stops = [StopEnvelope.for('session-a')];
    ingest.stopsRoute.status = 500;
    vi.spyOn(Math, 'random').mockReturnValue(1);
    const backoffSpy = TestRelay.spyOnBackoff();

    const running = TestRelay.start();
    await FakeTimers.fire(running, 3);
    expect(backoffSpy.mock.results.length).toBeGreaterThan(0);
    expect(await TestRelay.exists(mailbox.stopFile(StopEnvelope.ID))).toBe(
      false,
    );
    ingest.stopsRoute.status = undefined;

    expect(await FakeTimers.runUntil(running)).toBe('drained');
    expect(await TestRelay.exists(mailbox.stopFile(StopEnvelope.ID))).toBe(
      true,
    );
  });

  it.each([401, 403])(
    'halts when the stops route answers %i',
    async (status) => {
      ingest.stopsRoute.status = status;

      expect(await TestRelay.run()).toBe('halted');
    },
  );
});
