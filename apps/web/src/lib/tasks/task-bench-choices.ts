import type { TaskBench } from '#lib/api/tasks/task-contracts.ts';

/** The benches a task can be sent to, with the one the box starts on. `null` where Mission Control didn't send them. */
export interface TaskBenchChoices {
  benches: TaskBench[];
  /** The bench the person set as default, or `null` when none is set. */
  defaultBenchId: string | null;
}
