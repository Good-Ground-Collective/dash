import { z } from 'zod';

import type { Task } from '#src/tasks/contracts/task.ts';
import { taskLimits } from '#src/tasks/definitions/task-limits/task-limits.ts';
import { TaskLeases } from '#src/tasks/__tests__/support/task-leases.ts';
import type {
  BenchSlotRepository,
  BenchSlotUsage,
} from '#src/tasks/slots/repositories/bench-slots/bench-slot-repository.ts';
import type { TaskBenchSettingsRepository } from '#src/tasks/repositories/task-bench-settings/task-bench-settings-repository.ts';

const inMemoryBenchSlotsPropsSchema = z.object({
  stored: z.custom<Map<string, Task>>((value) => value instanceof Map),
  benchWorkspaceOf: z.custom<(benchId: string) => string | null>(
    (value) => value instanceof Function,
  ),
  benchSettings: z.custom<Pick<TaskBenchSettingsRepository, 'list'>>(),
});

/** Bench slots counted over tasks held in memory, by the rules of the Postgres repository. */
export class InMemoryBenchSlots implements BenchSlotRepository {
  private readonly stored: Map<string, Task>;
  private readonly benchWorkspaceOf: (benchId: string) => string | null;
  private readonly benchSettings: Pick<TaskBenchSettingsRepository, 'list'>;

  constructor(props: z.input<typeof inMemoryBenchSlotsPropsSchema>) {
    const parsed = inMemoryBenchSlotsPropsSchema.parse(props);
    this.stored = parsed.stored;
    this.benchWorkspaceOf = parsed.benchWorkspaceOf;
    this.benchSettings = parsed.benchSettings;
  }

  async usage(benchId: string): Promise<BenchSlotUsage> {
    const workspaceId = this.benchWorkspaceOf(benchId);
    const chosen =
      workspaceId === null
        ? undefined
        : (await this.benchSettings.list({ workspaceId })).get(benchId);
    const used = [...this.stored.values()]
      .filter((task) => task.benchId === benchId && TaskLeases.isHeld(task))
      .reduce((total, task) => total + task.slotWeight, 0);
    return {
      capacity: chosen?.maxSlots ?? taskLimits.maxRunningPerBench,
      used,
    };
  }
}
