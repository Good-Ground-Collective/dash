import { z } from 'zod';

import type { TaskSettings } from '#src/tasks/contracts/task.ts';
import { TaskOwnershipError } from '#src/tasks/errors.ts';
import type { TaskSettingsRepository } from '#src/tasks/repositories/task-settings/task-settings-repository.ts';

const inMemoryTaskSettingsPropsSchema = z.object({
  stored: z.custom<Map<string, TaskSettings>>((value) => value instanceof Map),
  benchOwners: z.custom<Map<string, string>>((value) => value instanceof Map),
  now: z
    .custom<() => Date>((value) => value instanceof Function)
    .default(() => () => new Date()),
});

/** Task settings held in memory, with the same rules as the Postgres repository. */
export class InMemoryTaskSettings implements TaskSettingsRepository {
  private readonly stored: Map<string, TaskSettings>;
  private readonly benchOwners: Map<string, string>;
  private readonly now: () => Date;

  constructor(props: z.input<typeof inMemoryTaskSettingsPropsSchema>) {
    const parsed = inMemoryTaskSettingsPropsSchema.parse(props);
    this.stored = parsed.stored;
    this.benchOwners = parsed.benchOwners;
    this.now = parsed.now;
  }

  async get(ownerUserId: string): Promise<TaskSettings | null> {
    const found = this.stored.get(ownerUserId);
    return found === undefined ? null : structuredClone(found);
  }

  async put(
    ownerUserId: string,
    defaultBenchId: string | null,
  ): Promise<TaskSettings> {
    if (
      defaultBenchId !== null &&
      this.benchOwners.get(defaultBenchId) !== ownerUserId
    ) {
      throw new TaskOwnershipError({ subject: 'bench' });
    }

    const settings: TaskSettings = {
      ownerUserId,
      defaultBenchId,
      updatedAt: this.now(),
    };
    this.stored.set(ownerUserId, settings);
    return structuredClone(settings);
  }
}
