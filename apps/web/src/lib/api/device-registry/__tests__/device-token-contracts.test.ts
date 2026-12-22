import { describe, expect, it } from 'vitest';
import { deviceTokenListSchema } from '#lib/api/device-registry/device-token-contracts.ts';

describe('deviceTokenListSchema', () => {
  it('reads a device that was never used and ignores the token start', () => {
    const list = deviceTokenListSchema.parse({
      devices: [
        {
          id: 'd1',
          name: 'Ada’s iPhone',
          platform: 'ios',
          tokenStart: 'dash_dev_AbCd',
          createdAt: '2026-11-26T18:00:00.000Z',
          lastUsedAt: null,
        },
      ],
    });

    expect(list.devices).toEqual([
      {
        id: 'd1',
        name: 'Ada’s iPhone',
        platform: 'ios',
        createdAt: new Date('2026-11-26T18:00:00.000Z'),
        lastUsedAt: null,
      },
    ]);
  });

  it('keeps a device whose platform this build doesn’t know', () => {
    const list = deviceTokenListSchema.parse({
      devices: [
        {
          id: 'd2',
          platform: 42,
          createdAt: '2026-11-26T18:00:00.000Z',
          lastUsedAt: '2026-11-27T09:30:00.000Z',
        },
      ],
    });

    expect(list.devices[0]).toMatchObject({
      platform: 'unknown',
      lastUsedAt: new Date('2026-11-27T09:30:00.000Z'),
    });
  });
});
