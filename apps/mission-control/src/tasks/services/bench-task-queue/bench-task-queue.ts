import { z } from 'zod';

import type { Task } from '#src/tasks/contracts/task.ts';
import type {
  TaskFinishProps,
  TaskUpdateProps,
} from '#src/tasks/contracts/task-operations.ts';
import type {
  TaskLeaseGrant,
  TaskOffers,
} from '#src/tasks/contracts/task-leases.ts';
import { taskLimits } from '#src/tasks/definitions/task-limits/task-limits.ts';
import {
  TaskLeaseLostError,
  TaskNotClaimableError,
} from '#src/tasks/errors.ts';
import type { TaskRepository } from '#src/tasks/repositories/tasks/task-repository.ts';
import { EarlierTurns } from '#src/tasks/services/bench-task-queue/earlier-turns.ts';
import {
  type TaskAssignedMessage,
  TaskAssignment,
} from '#src/tasks/services/bench-task-queue/task-assignment.ts';
import type { TaskAnnouncements } from '#src/tasks/services/task-announcements/task-announcements.ts';

const leasedBenchTaskQueuePropsSchema = z.object({
  tasks: z.custom<TaskRepository>(),
  announcements: z.custom<TaskAnnouncements>(),
  now: z
    .custom<() => Date>((value) => value instanceof Function)
    .default(() => () => new Date())
    .describe('The clock leases are measured on, set by tests.'),
});

export interface BenchTaskQueue {
  /** What the bench may claim and what it holds. `benchId` is the bench's own account, taken from its key. */
  offers(props: { benchId: string }): Promise<TaskOffers>;
  /** Hands the bench the queued task as a `task.assigned` message under a new claim and a lease. Rejects with `TaskNotClaimableError` when the task is taken, cancelled, not queued for this bench, or the bench already holds its two tasks. */
  claim(props: {
    benchId: string;
    taskId: string;
  }): Promise<TaskAssignedMessage>;
  /** Extends the lease of a task the bench holds under `claimId`. Rejects with `TaskLeaseLostError` when it does not. */
  renew(props: {
    benchId: string;
    taskId: string;
    claimId: string;
  }): Promise<TaskLeaseGrant>;
  /** Records a reported state and extends the lease. Rejects with `TaskLeaseLostError` as `renew` does. */
  update(
    props: Omit<TaskUpdateProps, 'now'> & { benchId: string },
  ): Promise<TaskLeaseGrant>;
  /** Ends the task as the bench reported. Sending the same ending again under the same claim changes nothing and answers the task as it ended. Rejects with `TaskLeaseLostError` when the claim is not the bench's for this task. */
  finish(
    props: Omit<TaskFinishProps, 'now'> & { benchId: string },
  ): Promise<Task>;
}

/** The bench's side of the research queue. Every call after the claim is fenced by the claim id, and a bench can only touch tasks queued to it. */
export class LeasedBenchTaskQueue implements BenchTaskQueue {
  private readonly tasks: TaskRepository;
  private readonly announcements: TaskAnnouncements;
  private readonly now: () => Date;

  constructor(props: z.input<typeof leasedBenchTaskQueuePropsSchema>) {
    const parsed = leasedBenchTaskQueuePropsSchema.parse(props);
    this.tasks = parsed.tasks;
    this.announcements = parsed.announcements;
    this.now = parsed.now;
  }

  async offers(props: { benchId: string }): Promise<TaskOffers> {
    const held = await this.tasks.held(props.benchId);
    const free = Math.max(0, taskLimits.maxRunningPerBench - held.length);
    const offered =
      free === 0 ? [] : await this.tasks.offers(props.benchId, free);

    return {
      offers: offered.map((task) => ({
        taskId: task.id,
        queuedAt: task.queuedAt,
      })),
      held: held.flatMap((task) =>
        task.claimId === null
          ? []
          : [{ taskId: task.id, claimId: task.claimId }],
      ),
    };
  }

  async claim(props: {
    benchId: string;
    taskId: string;
  }): Promise<TaskAssignedMessage> {
    const now = this.now();
    const result = await this.tasks.claim({ ...props, now });
    if (result.kind !== 'claimed') {
      throw new TaskNotClaimableError({ taskId: props.taskId });
    }

    const thread = await this.tasks.listForThread(result.task.threadId);
    const message = TaskAssignment.message({
      task: result.task,
      earlier: EarlierTurns.before({ task: result.task, thread }),
      now,
    });
    await this.announcements.announce({ task: result.task, now });
    return message;
  }

  async renew(props: {
    benchId: string;
    taskId: string;
    claimId: string;
  }): Promise<TaskLeaseGrant> {
    await this.holding(props);
    const result = await this.tasks.renew({ ...props, now: this.now() });
    if (result.kind === 'lease_lost') {
      throw new TaskLeaseLostError({ taskId: props.taskId });
    }
    return LeasedBenchTaskQueue.grant(result.task);
  }

  async update(
    props: Omit<TaskUpdateProps, 'now'> & { benchId: string },
  ): Promise<TaskLeaseGrant> {
    const { benchId, ...update } = props;
    const before = await this.holding({ benchId, ...update });
    const now = this.now();
    const result = await this.tasks.applyUpdate({ ...update, now });
    if (result.kind === 'lease_lost') {
      throw new TaskLeaseLostError({ taskId: props.taskId });
    }

    if (
      result.task.state !== before.state ||
      result.task.questionId !== before.questionId
    ) {
      await this.announcements.announce({ task: result.task, now });
    }
    return LeasedBenchTaskQueue.grant(result.task);
  }

  async finish(
    props: Omit<TaskFinishProps, 'now'> & { benchId: string },
  ): Promise<Task> {
    const { benchId, ...ending } = props;
    const held = await this.tasks.held(benchId);
    const firstEnding = held.some(
      (task) => task.id === ending.taskId && task.claimId === ending.claimId,
    );
    const now = this.now();
    const result = await this.tasks.finish({ ...ending, now });
    if (result.kind === 'lease_lost' || result.task.benchId !== benchId) {
      throw new TaskLeaseLostError({ taskId: props.taskId });
    }

    if (firstEnding) {
      await this.announcements.announce({ task: result.task, now });
    }
    return result.task;
  }

  private async holding(props: {
    benchId: string;
    taskId: string;
    claimId: string;
  }): Promise<Task> {
    const held = await this.tasks.held(props.benchId);
    const task = held.find(
      (candidate) =>
        candidate.id === props.taskId && candidate.claimId === props.claimId,
    );
    if (task === undefined) {
      throw new TaskLeaseLostError({ taskId: props.taskId });
    }
    return task;
  }

  private static grant(task: Task): TaskLeaseGrant {
    if (task.leaseExpiresAt === null) {
      throw new TaskLeaseLostError({ taskId: task.id });
    }
    return {
      leaseExpiresAt: task.leaseExpiresAt,
      cancelRequested: task.cancelRequestedAt !== null,
    };
  }
}
