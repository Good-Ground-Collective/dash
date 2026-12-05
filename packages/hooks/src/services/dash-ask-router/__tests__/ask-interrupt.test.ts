import { describe, expect, it } from 'vitest';

import { AskInterrupt } from '#src/services/dash-ask-router/ask-interrupt.js';

describe('AskInterrupt', () => {
  it('aborts on a signal and leaves no listeners once stopped', () => {
    const counts = () =>
      AskInterrupt.SIGNALS.map((name) => process.listenerCount(name));
    const before = counts();
    const interrupt = new AskInterrupt().start();

    expect(counts()).toEqual(before.map((count) => count + 1));
    process.emit('SIGHUP');
    expect(interrupt.signal.aborted).toBe(true);

    interrupt.stop();
    expect(counts()).toEqual(before);
  });
});
