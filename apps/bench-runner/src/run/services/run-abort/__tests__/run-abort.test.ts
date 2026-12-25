import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RunAbort } from '#src/run/services/run-abort/run-abort.ts';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('RunAbort ending a session', () => {
  it('aborts the signal, clears the time limit and leaves no reason', async () => {
    const abort = new RunAbort();
    abort.startTimer(1000);

    abort.endSession();
    await vi.advanceTimersByTimeAsync(1000);

    expect(abort.controller.signal.aborted).toBe(true);
    expect(abort.reason).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });
});
