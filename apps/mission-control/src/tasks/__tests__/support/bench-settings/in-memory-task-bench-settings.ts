import { z } from 'zod';

import type {
  TaskBenchLimits,
  TaskBenchSettings,
  TaskBenchSettingsChange,
} from '#src/tasks/contracts/task.ts';
import { TaskOwnershipError } from '#src/tasks/errors.ts';
import { defaultTaskBenchLimits } from '#src/tasks/definitions/task-limits/default-task-bench-limits.ts';
import type { TaskBenchSettingsRepository } from '#src/tasks/repositories/task-bench-settings/task-bench-settings-repository.ts';

/** One bench's chosen settings and who owns them. */
export interface StoredTaskBenchSettings {
  ownerUserId: string;
  benchId: string;
  settings: TaskBenchSettings;
}

const inMemoryTaskBenchSettingsPropsSchema = z.object({
  stored: z.custom<Map<string, StoredTaskBenchSettings>>(
    (value) => value instanceof Map,
  ),
  benchOwners: z.custom<Map<string, string>>((value) => value instanceof Map),
});

/** Bench task settings held in memory, with the same rules as the Postgres repository. */
export class InMemoryTaskBenchSettings implements TaskBenchSettingsRepository {
  private readonly stored: Map<string, StoredTaskBenchSettings>;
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
    if (found === undefined) {
      return structuredClone(defaultTaskBenchLimits);
    }
    const { maxSlots: _slots, ...limits } = found.settings;
    return structuredClone(limits);
  }

  async list(ownerUserId: string): Promise<Map<string, TaskBenchSettings>> {
    const chosen = new Map<string, TaskBenchSettings>();
    for (const row of this.stored.values()) {
      if (row.ownerUserId === ownerUserId) {
        chosen.set(row.benchId, structuredClone(row.settings));
      }
    }
    return chosen;
  }

  async put(
    ownerUserId: string,
    benchId: string,
    settings: TaskBenchSettingsChange,
  ): Promise<TaskBenchSettings> {
    if (this.benchOwners.get(benchId) !== ownerUserId) {
      throw new TaskOwnershipError({ subject: 'bench' });
    }
    const key = InMemoryTaskBenchSettings.key(ownerUserId, benchId);
    const saved: TaskBenchSettings = {
      ...structuredClone(settings),
      maxSlots:
        settings.maxSlots === undefined
          ? (this.stored.get(key)?.settings.maxSlots ?? null)
          : settings.maxSlots,
    };
    this.stored.set(key, { ownerUserId, benchId, settings: saved });
    return structuredClone(saved);
  }

  private static key(ownerUserId: string, benchId: string): string {
    return `${ownerUserId}/${benchId}`;
  }
}
