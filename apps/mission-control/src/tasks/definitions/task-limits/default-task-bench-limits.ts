import type { TaskBenchLimits } from '#src/tasks/contracts/task.ts';
import { taskLimits } from '#src/tasks/definitions/task-limits/task-limits.ts';

/** The limits a bench holds its tasks to when its owner chose none. */
export const defaultTaskBenchLimits: TaskBenchLimits = {
  taskTimeLimitMinutes: taskLimits.taskTimeLimitMs / 60_000,
  chatSilenceLimitMinutes: taskLimits.chatSilenceLimitMs / 60_000,
  chatIdleTimeoutMinutes: taskLimits.chatIdleTimeoutMs / 60_000,
};
