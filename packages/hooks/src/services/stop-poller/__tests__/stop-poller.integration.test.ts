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
});
