import { z } from 'zod';

import type { BenchSlotRepository } from '#src/tasks/slots/repositories/bench-slots/bench-slot-repository.ts';

const storedBenchSlotsPropsSchema = z.object({
  repository: z.custom<BenchSlotRepository>(),
});

export interface BenchSlots {
  /**
   * The bench's slots, how many its held tasks take, and how many are left. `free` is never below
   * zero, also when the owner lowered the slots under what the bench holds.
   */
  of(benchId: string): Promise<{
    capacity: number;
    used: number;
    free: number;
  }>;
}

/** The room a bench has for more work, counted by the weight of the tasks it holds. */
export class StoredBenchSlots implements BenchSlots {
  private readonly repository: BenchSlotRepository;

  constructor(props: z.input<typeof storedBenchSlotsPropsSchema>) {
    this.repository = storedBenchSlotsPropsSchema.parse(props).repository;
  }

  async of(benchId: string) {
    const { capacity, used } = await this.repository.usage(benchId);
    return { capacity, used, free: Math.max(0, capacity - used) };
  }
}
