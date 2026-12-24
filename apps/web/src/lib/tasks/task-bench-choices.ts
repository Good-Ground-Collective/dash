import type {
  TaskBench,
  TaskBenchSettingsEntry,
} from '#lib/api/tasks/task-contracts.ts';

/** The benches a task can be sent to, with the one the box starts on. */
export interface TaskBenchChoices {
  benches: TaskBench[];
  defaultBenchId: string | null;
}

/**
 * The benches and default bench of Settings → Tasks, with each bench's limits in minutes and
 * slots.
 */
export interface TaskSettingsChoices extends TaskBenchChoices {
  limits: TaskBenchSettingsEntry[];
}
