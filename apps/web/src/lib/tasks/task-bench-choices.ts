import type {
  TaskBench,
  TaskBenchLimitsEntry,
} from '#lib/api/tasks/task-contracts.ts';

/** The benches a task can be sent to, with the one the box starts on. */
export interface TaskBenchChoices {
  benches: TaskBench[];
  defaultBenchId: string | null;
}

/** The benches and default bench of Settings → Tasks, with each bench's limits in minutes. */
export interface TaskSettingsChoices extends TaskBenchChoices {
  limits: TaskBenchLimitsEntry[];
}
