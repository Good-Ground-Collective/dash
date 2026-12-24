import type { Database } from '#src/platform/services/database/database.ts';
import { DrizzleBenchSlotRepository } from '#src/tasks/slots/repositories/bench-slots/bench-slot-repository.ts';
import {
  type BenchSlots,
  StoredBenchSlots,
} from '#src/tasks/slots/services/bench-slots/bench-slots.ts';

/** Builds, on the database, what says how much room each bench has. */
export class DrizzleBenchSlotsModule {
  static on(props: { database: Database }) {
    const { database } = props;
    return {
      slots: new StoredBenchSlots({
        repository: new DrizzleBenchSlotRepository({ database }),
      }),
    } satisfies { slots: BenchSlots };
  }
}
