import { describe, expect, it } from 'vitest';

import { readerLeaseSchema } from '#src/mailbox/index.js';

describe('readerLeaseSchema', () => {
  it('accepts a lease and ignores fields it does not know', () => {
    const parsed = readerLeaseSchema.safeParse({
      reader: 'bench-daemon',
      pid: 7,
      renewedAt: '2026-12-07T10:00:00.000Z',
      expiresAt: '2026-12-07T10:01:00.000Z',
      later: true,
    });

    expect(parsed.success).toBe(true);
  });

  it('rejects a lease whose expiry is not a timestamp', () => {
    expect(
      readerLeaseSchema.safeParse({
        reader: 'bench-daemon',
        pid: 7,
        renewedAt: '2026-12-07T10:00:00.000Z',
        expiresAt: 'soon',
      }).success,
    ).toBe(false);
  });
});
