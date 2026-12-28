import { z } from 'zod';

import type { Task, TaskBenchLimits } from '#src/tasks/contracts/task.ts';
import { taskLimits } from '#src/tasks/definitions/task-limits/task-limits.ts';
import { defaultTaskBenchLimits } from '#src/tasks/definitions/task-limits/default-task-bench-limits.ts';
import type { TaskBenchSettingsRepository } from '#src/tasks/repositories/task-bench-settings/task-bench-settings-repository.ts';
import type { TaskLimitRepository } from '#src/tasks/repositories/tasks/task-limit-repository.ts';
import { TaskLeases } from '#src/tasks/__tests__/support/task-leases.ts';

const inMemoryTaskLimitsPropsSchema = z.object({
  stored: z.custom<Map<string, Task>>((value) => value instanceof Map),
  benchSettings: z.custom<Pick<TaskBenchSettingsRepository, 'get'>>(),
});

/** The tasks past their bench's limits, found over tasks held in memory by the rules of the Postgres repository. */
export class InMemoryTaskLimits implements TaskLimitRepository {
  private readonly stored: Map<string, Task>;
  private readonly benchSettings: Pick<TaskBenchSettingsRepository, 'get'>;

  constructor(props: z.input<typeof inMemoryTaskLimitsPropsSchema>) {
    const parsed = inMemoryTaskLimitsPropsSchema.parse(props);
    this.stored = parsed.stored;
    this.benchSettings = parsed.benchSettings;
  }

  async lapsed(now: Date): Promise<Task[]> {
    return this.oldestFirst('leaseExpiresAt')
      .filter(
        (task) =>
          TaskLeases.isHeld(task) &&
          task.leaseExpiresAt !== null &&
          task.leaseExpiresAt < now,
      )
      .map((task) => structuredClone(task));
  }

  async overTime(now: Date): Promise<Task[]> {
    const over: Task[] = [];
    for (const task of this.oldestFirst('startedAt')) {
      const limits = await this.limitsOf(task);
      const startedBefore =
        now.getTime() -
        limits.taskTimeLimitMinutes * 60_000 -
        taskLimits.leaseTtlMs;
      if (
        TaskLeases.isHeld(task) &&
        task.kind !== 'chat' &&
        (task.startedAt?.getTime() ?? Infinity) < startedBefore
      ) {
        over.push(structuredClone(task));
      }
    }
    return over;
  }

  async silent(now: Date): Promise<Task[]> {
    const silent: Task[] = [];
    for (const task of this.oldestFirst('lastProgressAt')) {
      const limits = await this.limitsOf(task);
      const lastHeardAt = task.lastProgressAt ?? task.startedAt;
      if (
        task.state === 'running' &&
        task.kind === 'chat' &&
        task.mission === null &&
        lastHeardAt !== null &&
        lastHeardAt.getTime() + limits.chatSilenceLimitMinutes * 60_000 <
          now.getTime()
      ) {
        silent.push(structuredClone(task));
      }
    }
    return silent;
  }

  private oldestFirst(
    orderBy: 'startedAt' | 'lastProgressAt' | 'leaseExpiresAt',
  ): Task[] {
    const time = (task: Task): number => task[orderBy]?.getTime() ?? 0;
    return [...this.stored.values()].sort((a, b) => time(a) - time(b));
  }

  private async limitsOf(task: Task): Promise<TaskBenchLimits> {
    return task.benchId === null
      ? { ...defaultTaskBenchLimits }
      : this.benchSettings.get({
          workspaceId: task.workspaceId,
          benchId: task.benchId,
        });
  }
}
