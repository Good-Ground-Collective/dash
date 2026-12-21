import type { TaskBench } from '#lib/api/tasks/task-contracts.ts';

/** The benches a task can be sent to, with the one the box starts on. */
export interface TaskBenchChoices {
  benches: TaskBench[];
  defaultBenchId: string | null;
}
