import { randomUUID } from 'node:crypto';

import { z } from 'zod';

import type {
  NewTask,
  ResearchThread,
  Task,
  TaskLinks,
} from '#src/tasks/contracts/task.ts';
import type {
  TaskCancelProps,
  TaskClaimProps,
  TaskClaimResult,
  TaskFinishProps,
  TaskFinishResult,
  TaskLeaseResult,
  TaskSweepFailureProps,
  TaskUpdateProps,
} from '#src/tasks/contracts/task-operations.ts';
import { taskLimits } from '#src/tasks/definitions/task-limits/task-limits.ts';
import { openTaskStates } from '#src/tasks/definitions/task-states/task-states.ts';
import { TaskOwnershipError } from '#src/tasks/errors.ts';
import { InMemoryTaskLimits } from '#src/tasks/__tests__/support/bench-settings/in-memory-task-limits.ts';
import { TaskLeases } from '#src/tasks/__tests__/support/task-leases.ts';
import type { TaskBenchSettingsRepository } from '#src/tasks/repositories/task-bench-settings/task-bench-settings-repository.ts';
import type { TaskRepository } from '#src/tasks/repositories/tasks/task-repository.ts';

const inMemoryTasksPropsSchema = z.object({
  stored: z.custom<Map<string, Task>>((value) => value instanceof Map),
  threads: z.custom<Map<string, ResearchThread>>(
    (value) => value instanceof Map,
  ),
  benchOwners: z.custom<Map<string, string>>((value) => value instanceof Map),
  benchSettings: z.custom<Pick<TaskBenchSettingsRepository, 'get'>>(),
});

/** Tasks held in memory, with the same rules as the Postgres repository. */
export class InMemoryTasks implements TaskRepository {
  private readonly stored: Map<string, Task>;
  private readonly threads: Map<string, ResearchThread>;
  private readonly benchOwners: Map<string, string>;
  private readonly limits: InMemoryTaskLimits;

  constructor(props: z.input<typeof inMemoryTasksPropsSchema>) {
    const parsed = inMemoryTasksPropsSchema.parse(props);
    this.stored = parsed.stored;
    this.threads = parsed.threads;
    this.benchOwners = parsed.benchOwners;
    this.limits = new InMemoryTaskLimits({
      stored: this.stored,
      benchSettings: parsed.benchSettings,
    });
  }

  async insert(task: NewTask): Promise<Task> {
    if (this.threads.get(task.threadId)?.ownerUserId !== task.ownerUserId) {
      throw new TaskOwnershipError({ subject: 'thread' });
    }
    if (
      task.benchId !== null &&
      this.benchOwners.get(task.benchId) !== task.ownerUserId
    ) {
      throw new TaskOwnershipError({ subject: 'bench' });
    }

    const created: Task = {
      ...structuredClone(task),
      id: randomUUID(),
      state: 'queued',
      failureReason: null,
      failureMessage: null,
      claimId: null,
      leaseExpiresAt: null,
      claimedAt: null,
      startedAt: null,
      endedAt: null,
      cancelRequestedAt: null,
      interruptRequestedAt: null,
      resumableAt: null,
      sessionId: null,
      questionId: null,
      resultArtifactId: null,
      resultArtifactVersion: null,
      answer: null,
      costUsd: null,
      numTurns: null,
      lastProgressAt: null,
      lastSeq: null,
    };
    this.stored.set(created.id, created);
    return structuredClone(created);
  }

  async find(ownerUserId: string, taskId: string): Promise<Task | null> {
    const found = this.stored.get(taskId);
    return found?.ownerUserId === ownerUserId ? structuredClone(found) : null;
  }

  async listForThread(threadId: string): Promise<Task[]> {
    return this.select((task) => task.threadId === threadId, 'queuedAt');
  }

  async firstLinksForThread(threadId: string): Promise<TaskLinks> {
    const [first] = this.select(
      (task) => task.threadId === threadId,
      'queuedAt',
    );
    return first === undefined ? {} : structuredClone(first.links);
  }

  async latestForThreads(threadIds: string[]): Promise<Map<string, Task>> {
    const latest = new Map<string, Task>();
    for (const task of this.select(
      (candidate) => threadIds.includes(candidate.threadId),
      'queuedAt',
    )) {
      latest.set(task.threadId, task);
    }
    return latest;
  }

  async latestDone(threadId: string): Promise<Task | null> {
    const done = this.select(
      (task) => task.threadId === threadId && task.state === 'done',
      'endedAt',
    );
    return done.at(-1) ?? null;
  }

  async offers(
    benchId: string,
    limit: number,
    options: { chat?: boolean; agents?: boolean } = {},
  ): Promise<Task[]> {
    return this.select(
      (task) => TaskLeases.isClaimableBy(task, { benchId, ...options }),
      'queuedAt',
    ).slice(0, limit);
  }

  async held(benchId: string): Promise<Task[]> {
    return this.select(
      (task) => task.benchId === benchId && TaskLeases.isHeld(task),
      'queuedAt',
    );
  }

  async claim(props: TaskClaimProps): Promise<TaskClaimResult> {
    const found = this.stored.get(props.taskId);
    if (found === undefined || !TaskLeases.isClaimableBy(found, props)) {
      return { kind: 'unavailable' };
    }
    if (
      (await this.held(props.benchId)).length >= taskLimits.maxRunningPerBench
    ) {
      return { kind: 'bench_full' };
    }
    found.state = 'running';
    found.claimId = randomUUID();
    found.claimedAt = props.now;
    found.startedAt = props.now;
    found.lastProgressAt = props.now;
    found.leaseExpiresAt = TaskLeases.leaseEnd(props.now);
    return { kind: 'claimed', task: structuredClone(found) };
  }

  async renew(props: {
    taskId: string;
    claimId: string;
    now: Date;
  }): Promise<TaskLeaseResult> {
    const found = this.heldUnder(props);
    if (found === undefined) {
      return { kind: 'lease_lost' };
    }
    found.leaseExpiresAt = TaskLeases.leaseEnd(props.now);
    return { kind: 'held', task: structuredClone(found) };
  }

  async applyUpdate(props: TaskUpdateProps): Promise<TaskLeaseResult> {
    const found = this.heldUnder(props);
    if (found === undefined) {
      return { kind: 'lease_lost' };
    }

    const stale =
      props.seq !== undefined &&
      found.lastSeq !== null &&
      props.seq <= found.lastSeq;

    if (!stale) {
      found.state = props.state;
      found.sessionId = props.sessionId ?? found.sessionId;
      found.questionId =
        props.state === 'waiting_on_you' ? (props.questionId ?? null) : null;
      found.resumableAt = props.state === 'resumable' ? props.now : null;
      found.lastSeq = props.seq ?? found.lastSeq;
      found.lastProgressAt = props.now;
      found.leaseExpiresAt = TaskLeases.leaseEnd(props.now);
    }
    return { kind: 'held', task: structuredClone(found) };
  }

  async finish(props: TaskFinishProps): Promise<TaskFinishResult> {
    const found = this.stored.get(props.taskId);
    if (found?.claimId !== props.claimId || found.benchId !== props.benchId) {
      return { kind: 'lease_lost' };
    }
    if (!TaskLeases.isHeld(found)) {
      return {
        kind: 'ended',
        task: structuredClone(found),
        transitioned: false,
      };
    }

    found.state = props.outcome;
    found.endedAt = props.now;
    found.failureReason =
      props.outcome === 'failed'
        ? (props.failure?.code ?? 'runner_error')
        : null;
    found.failureMessage =
      props.outcome === 'failed' ? (props.failure?.message ?? null) : null;
    found.resultArtifactId = props.artifact?.id ?? null;
    found.resultArtifactVersion = props.artifact?.version ?? null;
    found.answer = props.answer ?? null;
    found.costUsd = props.costUsd ?? null;
    found.numTurns = props.numTurns ?? null;
    found.sessionId = props.sessionId ?? found.sessionId;
    found.questionId = null;
    found.leaseExpiresAt = null;
    return { kind: 'ended', task: structuredClone(found), transitioned: true };
  }

  async requestCancel(props: TaskCancelProps): Promise<Task | null> {
    const found = this.stored.get(props.taskId);
    if (found?.ownerUserId !== props.ownerUserId || !TaskLeases.isHeld(found)) {
      return null;
    }
    found.cancelRequestedAt ??= props.now;
    return structuredClone(found);
  }

  async cancelQueued(props: TaskCancelProps): Promise<Task | null> {
    const found = this.stored.get(props.taskId);
    if (
      found?.ownerUserId !== props.ownerUserId ||
      !TaskLeases.isUnheldAndOpen(found)
    ) {
      return null;
    }
    found.state = 'cancelled';
    found.endedAt = props.now;
    return structuredClone(found);
  }

  async lapsed(now: Date): Promise<Task[]> {
    return this.select(
      (task) =>
        TaskLeases.isHeld(task) &&
        task.leaseExpiresAt !== null &&
        task.leaseExpiresAt < now,
      'leaseExpiresAt',
    );
  }

  overTime(now: Date): Promise<Task[]> {
    return this.limits.overTime(now);
  }

  silent(now: Date): Promise<Task[]> {
    return this.limits.silent(now);
  }

  async orphaned(): Promise<Task[]> {
    return this.select(
      (task) =>
        task.benchId === null &&
        openTaskStates.some((state) => state === task.state),
      'queuedAt',
    );
  }

  async queuedWithBench(): Promise<Task[]> {
    return this.select(
      (task) => task.benchId !== null && task.state === 'queued',
      'queuedAt',
    );
  }

  async failBySweep(props: TaskSweepFailureProps): Promise<Task | null> {
    const found = this.stored.get(props.taskId);
    if (
      found === undefined ||
      !openTaskStates.some((state) => state === found.state) ||
      (props.onlyIfState !== undefined && found.state !== props.onlyIfState) ||
      (props.lastProgressAt !== undefined &&
        (found.lastProgressAt?.getTime() ?? null) !==
          (props.lastProgressAt?.getTime() ?? null)) ||
      TaskLeases.leaseRenewedSince(found, props)
    ) {
      return null;
    }
    found.state = props.state;
    found.failureReason = props.reason;
    found.endedAt = props.now;
    found.claimId = null;
    found.leaseExpiresAt = null;
    found.questionId = null;
    return structuredClone(found);
  }

  private heldUnder(props: { taskId: string; claimId: string }) {
    const found = this.stored.get(props.taskId);
    return found?.claimId === props.claimId && TaskLeases.isHeld(found)
      ? found
      : undefined;
  }

  private select(
    fits: (task: Task) => boolean,
    orderBy: 'queuedAt' | 'endedAt' | 'leaseExpiresAt',
  ): Task[] {
    const time = (task: Task): number => task[orderBy]?.getTime() ?? 0;
    return [...this.stored.values()]
      .filter(fits)
      .sort((left, right) => time(left) - time(right))
      .map((task) => structuredClone(task));
  }
}
