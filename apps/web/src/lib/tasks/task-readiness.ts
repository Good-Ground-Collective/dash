import type { TaskBench } from '#lib/api/tasks/task-contracts.ts';
import { TaskWording } from '#lib/tasks/task-wording.ts';

/** How one bench reads in Settings → Tasks: whether it is up, and whether it can run a task. */
export interface TaskReadinessView {
  presence: 'Online' | 'Offline';
  label: string;
  ready: boolean;
}

/** The words for a bench's task readiness, from what Mission Control reports. */
export class TaskReadiness {
  /** “Ready”, “Pair again to allow tasks”, or “Cannot run tasks: <reason>”, with whether the bench is online. */
  static of(bench: TaskBench): TaskReadinessView {
    const refusal = TaskWording.benchRefusal(bench);
    return {
      presence: bench.online ? 'Online' : 'Offline',
      label: refusal ?? 'Ready',
      ready: refusal === null,
    };
  }
}
