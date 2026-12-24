import { describe, expect, it } from 'vitest';

import { StoredBenchSlots } from '#src/tasks/slots/services/bench-slots/bench-slots.ts';

describe('StoredBenchSlots', () => {
  it.each([
    [{ capacity: 4, used: 1 }, 3],
    [{ capacity: 4, used: 4 }, 0],
    [{ capacity: 1, used: 3 }, 0],
  ])('reads %o as %i free', async (usage, free) => {
    const slots = new StoredBenchSlots({
      repository: { usage: async () => usage },
    });

    expect(await slots.of('desk')).toEqual({ ...usage, free });
  });
});
