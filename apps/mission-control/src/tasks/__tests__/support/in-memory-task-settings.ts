import type { TaskSettings } from '#src/tasks/contracts/task.ts';
import type { TaskSettingsRepository } from '#src/tasks/repositories/task-settings/task-settings-repository.ts';

/** Task settings held in memory, with the same rules as the Postgres repository. */
export class InMemoryTaskSettings implements TaskSettingsRepository {
  private readonly stored: Map<string, TaskSettings>;
  private readonly now: () => Date;

  constructor(props: { stored: Map<string, TaskSettings>; now?: () => Date }) {
    this.stored = props.stored;
    this.now = props.now ?? (() => new Date());
  }

  async get(ownerUserId: string): Promise<TaskSettings | null> {
    const found = this.stored.get(ownerUserId);
    return found === undefined ? null : structuredClone(found);
  }

  async put(
    ownerUserId: string,
    defaultBenchId: string | null,
  ): Promise<TaskSettings> {
    const settings: TaskSettings = {
      ownerUserId,
      defaultBenchId,
      updatedAt: this.now(),
    };
    this.stored.set(ownerUserId, settings);
    return structuredClone(settings);
  }
}
