import { z } from 'zod';

import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type { TaskSweepFailureProps } from '#src/tasks/contracts/task-operations.ts';
import { taskLimits } from '#src/tasks/definitions/task-limits/task-limits.ts';
import type { ChatTaskRepository } from '#src/tasks/repositories/tasks/chat-task-repository.ts';
import type { TaskRepository } from '#src/tasks/repositories/tasks/task-repository.ts';
import type { TaskAnnouncements } from '#src/tasks/services/task-announcements/task-announcements.ts';

const endingTaskSweepPropsSchema = z.object({
  tasks: z.custom<TaskRepository>(),
  chatTasks:
    z.custom<Pick<ChatTaskRepository, 'resumableBefore' | 'closeIdle'>>(),
  principals: z.custom<Pick<ServicePrincipalRepository, 'find'>>(),
  announcements: z.custom<TaskAnnouncements>(),
});

export interface TaskSweep {
  /** Ends the tasks nobody is working on, as of `now`, and answers how many it ended. A task whose bench stopped renewing ends `failed` as `bench_lost`, or `cancelled` when its owner had asked it to stop. A research task past its bench's task time limit ends `failed` as `time_limit`, and a chat that its bench has not reported on for longer than the bench's silence limit ends `failed` as `silence_limit`; time a chat spends waiting on the owner never counts toward its silence. A task whose bench was removed ends `failed` as `bench_removed`, and so does a `queued` task whose bench account no longer holds `bench:tasks`, since that bench can never claim it. A chat resumable for seven days ends `done`. An ended task is never queued again: a full agent may already have changed things, so the owner decides on a retry. */
  run(props: { now: Date }): Promise<number>;
}

/** Looks for tasks that can no longer finish by themselves, so a lost bench never leaves a person waiting on an answer that is not coming. */
export class EndingTaskSweep implements TaskSweep {
  private readonly tasks: TaskRepository;
  private readonly chatTasks: Pick<
    ChatTaskRepository,
    'resumableBefore' | 'closeIdle'
  >;
  private readonly principals: Pick<ServicePrincipalRepository, 'find'>;
  private readonly announcements: TaskAnnouncements;

  constructor(props: z.input<typeof endingTaskSweepPropsSchema>) {
    const parsed = endingTaskSweepPropsSchema.parse(props);
    this.tasks = parsed.tasks;
    this.chatTasks = parsed.chatTasks;
    this.principals = parsed.principals;
    this.announcements = parsed.announcements;
  }

  async run(props: { now: Date }): Promise<number> {
    const { now } = props;
    let ended = 0;

    for (const task of await this.tasks.lapsed(now)) {
      ended += await this.end({
        taskId: task.id,
        reason: 'bench_lost',
        state: task.cancelRequestedAt === null ? 'failed' : 'cancelled',
        leaseExpiredBefore: now,
        now,
      });
    }
    for (const task of await this.tasks.overTime(now)) {
      ended += await this.end({
        taskId: task.id,
        reason: 'time_limit',
        state: 'failed',
        now,
      });
    }
    for (const task of await this.tasks.silent(now)) {
      ended += await this.end({
        taskId: task.id,
        reason: 'silence_limit',
        state: 'failed',
        onlyIfState: 'running',
        lastProgressAt: task.lastProgressAt,
        now,
      });
    }
    for (const task of await this.tasks.orphaned()) {
      ended += await this.end({
        taskId: task.id,
        reason: 'bench_removed',
        state: 'failed',
        now,
      });
    }
    const scopeByBench = new Map<string, boolean>();
    for (const task of await this.tasks.queuedWithBench()) {
      if (await this.canTakeTasks(task.benchId, scopeByBench)) {
        continue;
      }
      ended += await this.end({
        taskId: task.id,
        reason: 'bench_removed',
        state: 'failed',
        onlyIfState: 'queued',
        now,
      });
    }
    return ended + (await this.closeIdleChats(now));
  }

  private async closeIdleChats(now: Date): Promise<number> {
    const cutoff = new Date(now.getTime() - taskLimits.chatResumableMs);
    let closed = 0;
    for (const chat of await this.chatTasks.resumableBefore(cutoff)) {
      const done = await this.chatTasks.closeIdle({
        taskId: chat.id,
        resumableBefore: cutoff,
        now,
      });
      if (done !== null) {
        await this.announcements.announce({ task: done, now });
        closed += 1;
      }
    }
    return closed;
  }

  private async canTakeTasks(
    benchId: string | null,
    known: Map<string, boolean>,
  ): Promise<boolean> {
    if (benchId === null) {
      return true;
    }
    const remembered = known.get(benchId);
    if (remembered !== undefined) {
      return remembered;
    }
    const bench = await this.principals.find({ id: benchId });
    const can = bench === null || bench.scopes.includes('bench:tasks');
    known.set(benchId, can);
    return can;
  }

  private async end(failure: TaskSweepFailureProps): Promise<number> {
    const failed = await this.tasks.failBySweep(failure);
    if (failed === null) {
      return 0;
    }
    await this.announcements.announce({ task: failed, now: failure.now });
    return 1;
  }
}
