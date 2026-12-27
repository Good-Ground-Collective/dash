import { describe, expect, it } from 'vitest';
import { ConnectionStates } from '#lib/connections/connection-states.ts';

describe('ConnectionStates.of', () => {
  it.each([
    ['nothing is wrong', {}, 'Connected', 'ok'],
    ['there is no error', { error: null, stale: false }, 'Connected', 'ok'],
    ['the last read is old', { stale: true }, 'Stale', 'warn'],
    [
      'a read failed',
      { error: 'rate-limited', stale: true },
      'Failing',
      'warn',
    ],
    [
      'the token expired',
      { expired: true, error: 'rejected' },
      'Expired',
      'warn',
    ],
  ])('when %s says %o is %s', (_when, props, label, tone) => {
    expect(ConnectionStates.of(props)).toEqual({ label, tone });
  });
});
