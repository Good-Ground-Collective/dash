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

  it("rejects with a failing item's error and starts no later batch", async () => {
    const started: number[] = [];
    const failure = new Error('provider refused item 2');

    await expect(
      BatchedWork.map({
        items: Array.from({ length: 12 }, (_, index) => index),
        work: async (item) => {
          started.push(item);
          if (item === 2) {
            throw failure;
          }
          return Promise.resolve(item);
        },
      }),
    ).rejects.toBe(failure);

    expect(started.filter((item) => item >= 5)).toEqual([]);
  });

  it('answers an empty list without work', async () => {
    await expect(
      BatchedWork.map({ items: [], work: async () => Promise.resolve(1) }),
    ).resolves.toEqual([]);
  });
});
