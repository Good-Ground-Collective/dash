import { z } from 'zod';

import type { TaskBenchLimits } from '#src/tasks/contracts/task.ts';
import { TaskOwnershipError } from '#src/tasks/errors.ts';
import { defaultTaskBenchLimits } from '#src/tasks/definitions/task-limits/default-task-bench-limits.ts';
import type { TaskBenchSettingsRepository } from '#src/tasks/repositories/task-bench-settings/task-bench-settings-repository.ts';

/** One bench's chosen limits and who owns them. */
export interface StoredTaskBenchLimits {
  ownerUserId: string;
  benchId: string;
  limits: TaskBenchLimits;
}

const inMemoryTaskBenchSettingsPropsSchema = z.object({
  stored: z.custom<Map<string, StoredTaskBenchLimits>>(
    (value) => value instanceof Map,
  ),
  benchOwners: z.custom<Map<string, string>>((value) => value instanceof Map),
});

/** Bench task limits held in memory, with the same rules as the Postgres repository. */
export class InMemoryTaskBenchSettings implements TaskBenchSettingsRepository {
  private readonly stored: Map<string, StoredTaskBenchLimits>;
  private readonly benchOwners: Map<string, string>;

  constructor(props: z.input<typeof inMemoryTaskBenchSettingsPropsSchema>) {
    const parsed = inMemoryTaskBenchSettingsPropsSchema.parse(props);
    this.stored = parsed.stored;
    this.benchOwners = parsed.benchOwners;
  }

  async get(ownerUserId: string, benchId: string): Promise<TaskBenchLimits> {
    const found = this.stored.get(
      InMemoryTaskBenchSettings.key(ownerUserId, benchId),
    );
    return structuredClone(found?.limits ?? defaultTaskBenchLimits);
  }

  async list(ownerUserId: string): Promise<Map<string, TaskBenchLimits>> {
    const chosen = new Map<string, TaskBenchLimits>();
    for (const row of this.stored.values()) {
      if (row.ownerUserId === ownerUserId) {
        chosen.set(row.benchId, structuredClone(row.limits));
      }
    }
    return chosen;
  }

  async put(
    ownerUserId: string,
    benchId: string,
    limits: TaskBenchLimits,
  ): Promise<TaskBenchLimits> {
    if (this.benchOwners.get(benchId) !== ownerUserId) {
      throw new TaskOwnershipError({ subject: 'bench' });
    }
    this.stored.set(InMemoryTaskBenchSettings.key(ownerUserId, benchId), {
      ownerUserId,
      benchId,
      limits: structuredClone(limits),
    });
    return structuredClone(limits);
  }

  private static key(ownerUserId: string, benchId: string): string {
    return `${ownerUserId}/${benchId}`;
  }
}
