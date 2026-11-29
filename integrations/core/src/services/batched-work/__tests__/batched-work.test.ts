import { describe, expect, it } from 'vitest';

import { BatchedWork } from '#src/services/batched-work/batched-work.ts';

describe('BatchedWork', () => {
  it('never has more than five reads in flight, and keeps item order', async () => {
    let inFlight = 0;
    let peak = 0;
    const items = Array.from({ length: 12 }, (_, index) => index);

    const results = await BatchedWork.map({
      items,
      work: async (item) => {
        inFlight += 1;
        peak = Math.max(peak, inFlight);
        await new Promise((resolve) => {
          setTimeout(resolve, 1);
        });
        inFlight -= 1;
        return item * 2;
      },
    });

    expect(peak).toBe(5);
    expect(results).toEqual(items.map((item) => item * 2));
  });

  it('answers an empty list without work', async () => {
    await expect(
      BatchedWork.map({ items: [], work: async () => Promise.resolve(1) }),
    ).resolves.toEqual([]);
  });
});
