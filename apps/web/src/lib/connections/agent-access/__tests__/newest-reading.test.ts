import { describe, expect, it } from 'vitest';
import { NewestReading } from '#lib/connections/agent-access/newest-reading.ts';

describe('NewestReading', () => {
  it('refuses an older answer that arrives after a newer one', () => {
    const order = new NewestReading();
    const older = order.ask();
    const newer = order.ask();

    expect(newer()).toBe(true);
    expect(older()).toBe(false);
  });

  it('takes answers that arrive in the order asked', () => {
    const order = new NewestReading();
    const older = order.ask();
    const newer = order.ask();

    expect(older()).toBe(true);
    expect(newer()).toBe(true);
  });
});
