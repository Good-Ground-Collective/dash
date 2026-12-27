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
  /** “Ready”, or why `TaskWording.benchRefusal` refuses the bench, with whether it is online. */
  static of(bench: TaskBench): TaskReadinessView {
    const refusal = TaskWording.benchRefusal(bench);
    return {
      presence: bench.online ? 'Online' : 'Offline',
      label: refusal ?? 'Ready',
      ready: refusal === null,
    };
  }
}
