import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import { DrizzleBenchConfigRepository } from '#src/benches/repositories/bench-configs/bench-config-repository.ts';
import { DrizzleBenchStateRepository } from '#src/benches/repositories/bench-states/bench-state-repository.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import { DrizzleBenchSlotRepository } from '#src/tasks/repositories/bench-slots/bench-slot-repository.ts';
import {
  type BenchSlots,
  StoredBenchSlots,
} from '#src/tasks/services/bench-slots/bench-slots.ts';
import {
  OwnerTaskBenchPicker,
  type TaskBenchPicker,
} from '#src/tasks/services/task-bench-picker/task-bench-picker.ts';

/** Builds, on the database, what says how much room each bench has. */
export class DrizzleBenchSlotsModule {
  /** `slots` counts a bench's room, and `benchPicker` is the list a person picks a bench from, which shows how full each one is. */
  static on(props: {
    database: Database;
    principals: Pick<ServicePrincipalRepository, 'listOwnedBy'>;
  }) {
    const { database, principals } = props;
    const slots = new StoredBenchSlots({
      repository: new DrizzleBenchSlotRepository({ database }),
    });
    return {
      slots,
      benchPicker: new OwnerTaskBenchPicker({
        principals,
        slots,
        states: new DrizzleBenchStateRepository({ database }),
        configs: new DrizzleBenchConfigRepository({ database }),
      }),
    } satisfies { slots: BenchSlots; benchPicker: TaskBenchPicker };
  }
}
