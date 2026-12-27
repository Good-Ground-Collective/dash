import { z } from 'zod';

import type { ReportedRateLimit } from '#src/agent-profiles/contracts/claude-rate-limit-reading.ts';
import type { ClaudeTokenRunReports } from '#src/agent-profiles/services/claude-token-run-reports/claude-token-run-reports.ts';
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
import type { ChatTaskRepository } from '#src/tasks/repositories/tasks/chat-task-repository.ts';
import type { TaskChatMessageRepository } from '#src/tasks/repositories/task-chat-messages/task-chat-message-repository.ts';
import type { TaskBenchSettingsRepository } from '#src/tasks/repositories/task-bench-settings/task-bench-settings-repository.ts';
import type { TaskRepository } from '#src/tasks/repositories/tasks/task-repository.ts';
import { EarlierTurns } from '#src/tasks/services/bench-task-queue/earlier-turns.ts';
import {
  type TaskAssignedMessage,
  TaskAssignment,
} from '#src/tasks/services/bench-task-queue/task-assignment.ts';
import type { BenchSlots } from '#src/tasks/slots/services/bench-slots/bench-slots.ts';
import type { BenchCapabilities } from '#src/tasks/services/bench-capabilities/bench-capabilities.ts';
import type { ClaudeTokenWaits } from '#src/tasks/services/claude-token-waits/claude-token-waits.ts';
import {
  type ResumableRequeue,
  WaitingResumableRequeue,
} from '#src/tasks/services/resumable-requeue/resumable-requeue.ts';
import type { TaskAnnouncements } from '#src/tasks/services/task-announcements/task-announcements.ts';

const leasedBenchTaskQueuePropsSchema = z.object({
  tasks: z.custom<TaskRepository>(),
  slots: z.custom<BenchSlots>(),
  benchSettings: z.custom<Pick<TaskBenchSettingsRepository, 'get'>>(),
  announcements: z.custom<TaskAnnouncements>(),
  messages: z.custom<Pick<TaskChatMessageRepository, 'pending'>>(),
  chatTasks: z.custom<Pick<ChatTaskRepository, 'resume' | 'openForBench'>>(),
  capabilities: z.custom<BenchCapabilities>(),
  tokenWaits: z.custom<ClaudeTokenWaits>(),
  tokenRunReports: z.custom<ClaudeTokenRunReports>(),
});

export interface BenchTaskQueue {
  /**
   * What the bench may claim, what it holds, its slots, and its chats that have not ended. The
   * offers together weigh no more than the bench's free slots. A chat is offered only while the
   * bench's latest `bench.info` reports chat, an agent task only while it reports agents, and a
   * task with no agent only while it reports personal work. A mission that runs on the host is
   * offered only to a Mac. A
   * `resumable` chat holds no slot, and a task waiting for a Claude token is not offered. `benchId`
   * is the bench's own account, taken from its key.
   */
  offers(props: { benchId: string }): Promise<TaskOffers>;
  /**
   * Hands the bench the queued task as a `task.assigned` message under a new claim and a lease.
   * Rejects with `TaskNotClaimableError` when the task is taken, cancelled, not queued for this
   * bench, the task weighs more than the bench's free slots, or the person who started it has no
   * usable Claude token for it.
   */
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
  /**
   * Records a reported state and extends the lease, and keeps a `rateLimit` reading on the token
   * the run draws on. A chat reported `resumable` is released, and queued again at once when an
   * owner message is still waiting, or when it is a mission the owner has not paused or stopped. A
   * mission reported `resumable` after its owner asked it to stop or cancel ends `cancelled`
   * instead. Any other task reported `resumable` keeps running. Rejects with `TaskLeaseLostError`
   * as `renew` does.
   */
  update(
    props: Omit<TaskUpdateProps, 'now'> & {
      benchId: string;
      rateLimit?: ReportedRateLimit;
    },
  ): Promise<TaskLeaseGrant>;
  /**
   * Ends the task as the bench reported. A `claude_auth_failed` failure marks the run's Claude token
   * broken, unless the token is gone or its owner replaced the value since the claim, whether or not
   * the run's credentials were revoked. Sending the same ending again under the same claim changes nothing and answers the task
   * as it ended. Rejects with `TaskLeaseLostError` when the claim is not the bench's for this task.
   *
   * A chat whose credentials were revoked is released as `resumable`, and queued again as after an
   * update. It gives up its claim, so a repeat of that ending is rejected with
   * `TaskLeaseLostError`.
   */
  finish(
    props: Omit<TaskFinishProps, 'now'> & { benchId: string },
  ): Promise<Task>;
}

/** The bench's side of the research queue. Every call after the claim is fenced by the claim id, and a bench can only touch tasks queued to it. */
export class LeasedBenchTaskQueue implements BenchTaskQueue {
  private readonly tasks: TaskRepository;
  private readonly slots: BenchSlots;
  private readonly benchSettings: Pick<TaskBenchSettingsRepository, 'get'>;
  private readonly announcements: TaskAnnouncements;
  private readonly requeue: ResumableRequeue;
  private readonly chatTasks: Pick<
    ChatTaskRepository,
    'resume' | 'openForBench'
  >;
  private readonly capabilities: BenchCapabilities;
  private readonly tokenWaits: ClaudeTokenWaits;
  private readonly tokenRunReports: ClaudeTokenRunReports;

  constructor(props: z.input<typeof leasedBenchTaskQueuePropsSchema>) {
    const parsed = leasedBenchTaskQueuePropsSchema.parse(props);
    this.tasks = parsed.tasks;
    this.slots = parsed.slots;
    this.benchSettings = parsed.benchSettings;
    this.announcements = parsed.announcements;
    this.requeue = new WaitingResumableRequeue(parsed);
    this.chatTasks = parsed.chatTasks;
    this.capabilities = parsed.capabilities;
    this.tokenWaits = parsed.tokenWaits;
    this.tokenRunReports = parsed.tokenRunReports;
  }

  async offers(props: { benchId: string }): Promise<TaskOffers> {
    const held = await this.tasks.held(props.benchId);
    const { capacity, free } = await this.slots.of(props.benchId);
    const offered = free === 0 ? [] : await this.startable(props, free);

    return {
      capacity,
      offers: offered.map((task) => ({
        taskId: task.id,
        queuedAt: task.queuedAt,
      })),
      held: held.flatMap((task) =>
        task.claimId === null
          ? []
          : [{ taskId: task.id, claimId: task.claimId }],
      ),
      chats: (await this.chatTasks.openForBench(props.benchId)).map((chat) => ({
        taskId: chat.id,
        state: chat.state,
      })),
    };
  }

  async claim(props: {
    benchId: string;
    taskId: string;
  }): Promise<TaskAssignedMessage> {
    const now = new Date();
    const result = await this.tasks.claim({
      ...props,
      now,
      ...(await this.capabilities.of(props)),
    });
    if (result.kind !== 'claimed') {
      throw new TaskNotClaimableError({ taskId: props.taskId });
    }

    const thread = await this.tasks.listForThread(result.task.threadId);
    const message = TaskAssignment.message({
      task: result.task,
      earlier: EarlierTurns.before({ task: result.task, thread }),
      limits: await this.benchSettings.get(props.benchId),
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
    const result = await this.tasks.renew({ ...props, now: new Date() });
    if (result.kind === 'lease_lost') {
      throw new TaskLeaseLostError({ taskId: props.taskId });
    }
    return LeasedBenchTaskQueue.grant(result.task, new Date());
  }

  async update(
    props: Omit<TaskUpdateProps, 'now'> & {
      benchId: string;
      rateLimit?: ReportedRateLimit;
    },
  ): Promise<TaskLeaseGrant> {
    const { benchId, rateLimit, ...reported } = props;
    const before = await this.holding({ benchId, ...reported });
    const update = {
      ...reported,
      state:
        reported.state === 'resumable' && before.kind !== 'chat'
          ? ('running' as const)
          : reported.state,
    };
    const now = new Date();
    const result = await this.tasks.applyUpdate({ ...update, now });
    if (result.kind === 'lease_lost') {
      throw new TaskLeaseLostError({ taskId: props.taskId });
    }

    const grant = LeasedBenchTaskQueue.grant(result.task, now);
    const task = (await this.requeue.requeue(result.task)) ?? result.task;
    if (task.state !== before.state || task.questionId !== before.questionId) {
      await this.announcements.announce({ task, now });
    }
    await this.recordReading(result.task, rateLimit);
    return grant;
  }

  async finish(
    props: Omit<TaskFinishProps, 'now'> & { benchId: string },
  ): Promise<Task> {
    const now = new Date();
    const result = await this.tasks.finish({ ...props, now });
    if (result.kind === 'lease_lost') {
      throw new TaskLeaseLostError({ taskId: props.taskId });
    }

    if (!result.transitioned) {
      return result.task;
    }

    let task = result.task;
    try {
      await this.markRefusedToken(result.task, { ...props, now });
    } finally {
      task = (await this.requeue.requeue(result.task)) ?? result.task;
      await this.announcements.announce({ task, now });
    }
    return task;
  }

  /**
   * The tasks the bench could claim now among its oldest `offerScanLimit` queued ones that each fit
   * its `free` slots. Those waiting for a Claude token are passed over, so they take none of the
   * offers; work queued behind the whole scan is not seen.
   */
  private async startable(
    props: { benchId: string },
    free: number,
  ): Promise<Task[]> {
    const queued = await this.tasks.offers(
      props.benchId,
      taskLimits.offerScanLimit,
      { ...(await this.capabilities.of(props)), maxSlotWeight: free },
    );
    const waiting = await this.tokenWaits.among(queued);
    return LeasedBenchTaskQueue.fitting(
      queued.filter((task) => !waiting.has(task.id)),
      free,
    );
  }

  private async recordReading(
    task: Task,
    reading: ReportedRateLimit | undefined,
  ): Promise<void> {
    if (task.claudeTokenId !== null && reading !== undefined) {
      await this.tokenRunReports.record({
        claudeTokenId: task.claudeTokenId,
        reading,
      });
    }
  }

  /**
   * Goes by the failure the bench reported, not the one the task records: a chat released after a
   * revocation records `credentials_revoked` though Claude may have refused a token that still
   * exists.
   */
  private async markRefusedToken(
    task: Task,
    report: Pick<TaskFinishProps, 'outcome' | 'failure' | 'now'>,
  ): Promise<void> {
    if (
      task.claudeTokenId !== null &&
      task.claimedAt !== null &&
      report.outcome === 'failed' &&
      report.failure?.code === 'claude_auth_failed'
    ) {
      await this.tokenRunReports.markBroken({
        claudeTokenId: task.claudeTokenId,
        reason: report.failure.message || 'Claude refused the token.',
        at: report.now,
        claimedAt: task.claimedAt,
      });
    }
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

  /**
   * The oldest of `tasks` that together weigh at most `free`. One too heavy for what is left is
   * passed over for a lighter one behind it, so lighter tasks are packed ahead of a heavier older
   * one, and the heavier task can wait indefinitely while lighter work keeps arriving.
   */
  private static fitting(tasks: Task[], free: number): Task[] {
    const fitting: Task[] = [];
    let remaining = free;
    for (const task of tasks) {
      if (task.slotWeight <= remaining) {
        fitting.push(task);
        remaining -= task.slotWeight;
      }
    }
    return fitting;
  }

  /** A revoked chat its report just released holds no lease, so its bench is told the lease ends `now`. */
  private static grant(task: Task, now: Date): TaskLeaseGrant {
    const credentialsRevoked = task.credentialsRevokedAt !== null;
    const leaseExpiresAt =
      task.leaseExpiresAt ?? (credentialsRevoked ? now : null);
    if (leaseExpiresAt === null) {
      throw new TaskLeaseLostError({ taskId: task.id });
    }
    return {
      leaseExpiresAt,
      cancelRequested: task.cancelRequestedAt !== null,
      credentialsRevoked,
    };
  }
}
