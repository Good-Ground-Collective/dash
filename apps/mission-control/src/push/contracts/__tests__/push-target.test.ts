import { describe, expect, it } from 'vitest';

import { pushTargetsSchema } from '#src/push/contracts/push-target.ts';

describe('Reading recorded push targets', () => {
  it('reads a target recorded without a kind as Web Push', () => {
    const legacy = {
      id: 's1',
      endpoint: 'https://x.example',
      p256dh: 'k',
      auth: 'a',
    };

    expect(pushTargetsSchema.parse([legacy])).toEqual([
      { kind: 'webpush', ...legacy },
    ]);
  });

  it('reads an APNs target as it was recorded', () => {
    const apns = {
      kind: 'apns',
      id: 'r1',
      apnsToken: 'ab',
      environment: 'sandbox',
    };

    expect(pushTargetsSchema.parse([apns])).toEqual([apns]);
  });

  it('does not read a target without a kind as APNs because it carries an APNs token', () => {
    const legacy = {
      id: 's1',
      endpoint: 'https://x.example',
      p256dh: 'k',
      auth: 'a',
      apnsToken: 'ab',
    };

    expect(pushTargetsSchema.parse([legacy])).toEqual([
      {
        kind: 'webpush',
        id: 's1',
        endpoint: 'https://x.example',
        p256dh: 'k',
        auth: 'a',
      },
    ]);
  });
});
