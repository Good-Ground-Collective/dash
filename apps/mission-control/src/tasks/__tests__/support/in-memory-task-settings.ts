import { z } from 'zod';

import type { TaskSettings } from '#src/tasks/contracts/task-settings/task-settings.ts';
import { TaskOwnershipError } from '#src/tasks/errors.ts';
import type { TaskSettingsRepository } from '#src/tasks/repositories/task-settings/task-settings-repository.ts';

const inMemoryTaskSettingsPropsSchema = z.object({
  stored: z.custom<Map<string, TaskSettings>>((value) => value instanceof Map),
  benchWorkspaceOf: z.custom<(benchId: string) => string | null>(
    (value) => value instanceof Function,
  ),
  now: z
    .custom<() => Date>((value) => value instanceof Function)
    .default(() => () => new Date()),
});

/** Task settings held in memory, with the same rules as the Postgres repository. */
export class InMemoryTaskSettings implements TaskSettingsRepository {
  private readonly stored: Map<string, TaskSettings>;
  private readonly benchWorkspaceOf: (benchId: string) => string | null;
  private readonly now: () => Date;

  constructor(props: z.input<typeof inMemoryTaskSettingsPropsSchema>) {
    const parsed = inMemoryTaskSettingsPropsSchema.parse(props);
    this.stored = parsed.stored;
    this.benchWorkspaceOf = parsed.benchWorkspaceOf;
    this.now = parsed.now;
  }

  async get(props: {
    ownerUserId: string;
    workspaceId: string;
  }): Promise<TaskSettings | null> {
    const found = this.stored.get(InMemoryTaskSettings.key(props));
    return found === undefined ? null : structuredClone(found);
  }

  async put(props: {
    ownerUserId: string;
    workspaceId: string;
    defaultBenchId: string | null;
  }): Promise<TaskSettings> {
    const { ownerUserId, workspaceId, defaultBenchId } = props;
    if (
      defaultBenchId !== null &&
      this.benchWorkspaceOf(defaultBenchId) !== workspaceId
    ) {
      throw new TaskOwnershipError({ subject: 'bench' });
    }

    const settings: TaskSettings = {
      ownerUserId,
      workspaceId,
      defaultBenchId,
      updatedAt: this.now(),
    };
    this.stored.set(InMemoryTaskSettings.key(props), settings);
    return structuredClone(settings);
  }

  private static key(props: {
    ownerUserId: string;
    workspaceId: string;
  }): string {
    return `${props.ownerUserId}/${props.workspaceId}`;
  }
}
