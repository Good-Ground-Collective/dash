import { z } from 'zod';

import type {
  TaskBenchLimits,
  TaskBenchSettings,
  TaskBenchSettingsChange,
} from '#src/tasks/contracts/task.ts';
import type { BenchPlace } from '#src/tasks/contracts/task-operations.ts';
import { TaskOwnershipError } from '#src/tasks/errors.ts';
import { defaultTaskBenchLimits } from '#src/tasks/definitions/task-limits/default-task-bench-limits.ts';
import type { TaskBenchSettingsRepository } from '#src/tasks/repositories/task-bench-settings/task-bench-settings-repository.ts';

/** One bench's chosen settings and who saved them last. */
export interface StoredTaskBenchSettings {
  benchId: string;
  updatedBy: string | null;
  settings: TaskBenchSettings;
}

const inMemoryTaskBenchSettingsPropsSchema = z.object({
  stored: z.custom<Map<string, StoredTaskBenchSettings>>(
    (value) => value instanceof Map,
  ),
  benchWorkspaceOf: z.custom<(benchId: string) => string | null>(
    (value) => value instanceof Function,
  ),
});

/** Bench task settings held in memory, with the same rules as the Postgres repository. */
export class InMemoryTaskBenchSettings implements TaskBenchSettingsRepository {
  private readonly stored: Map<string, StoredTaskBenchSettings>;
  private readonly benchWorkspaceOf: (benchId: string) => string | null;

  constructor(props: z.input<typeof inMemoryTaskBenchSettingsPropsSchema>) {
    const parsed = inMemoryTaskBenchSettingsPropsSchema.parse(props);
    this.stored = parsed.stored;
    this.benchWorkspaceOf = parsed.benchWorkspaceOf;
  }

  async get(bench: BenchPlace): Promise<TaskBenchLimits> {
    const found = this.stored.get(bench.benchId);
    if (
      found === undefined ||
      this.benchWorkspaceOf(bench.benchId) !== bench.workspaceId
    ) {
      return structuredClone(defaultTaskBenchLimits);
    }
    const { maxSlots: _slots, ...limits } = found.settings;
    return structuredClone(limits);
  }

  async list(props: {
    workspaceId: string;
  }): Promise<Map<string, TaskBenchSettings>> {
    const chosen = new Map<string, TaskBenchSettings>();
    for (const row of this.stored.values()) {
      if (this.benchWorkspaceOf(row.benchId) === props.workspaceId) {
        chosen.set(row.benchId, structuredClone(row.settings));
      }
    }
    return chosen;
  }

  async put(props: {
    updatedBy: string;
    workspaceId: string;
    benchId: string;
    settings: TaskBenchSettingsChange;
  }): Promise<TaskBenchSettings> {
    const { updatedBy, workspaceId, benchId, settings } = props;
    if (this.benchWorkspaceOf(benchId) !== workspaceId) {
      throw new TaskOwnershipError({ subject: 'bench' });
    }
    const saved: TaskBenchSettings = {
      ...structuredClone(settings),
      maxSlots:
        settings.maxSlots === undefined
          ? (this.stored.get(benchId)?.settings.maxSlots ?? null)
          : settings.maxSlots,
    };
    this.stored.set(benchId, { benchId, updatedBy, settings: saved });
    return structuredClone(saved);
  }
}
