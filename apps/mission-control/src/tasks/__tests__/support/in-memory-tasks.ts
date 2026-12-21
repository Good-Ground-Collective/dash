import { randomUUID } from 'node:crypto';

import type { NewTask, Task } from '#src/tasks/contracts/task.ts';
import type {
  TaskClaimResult,
  TaskFinishProps,
  TaskLeaseResult,
  TaskSweepFailureProps,
  TaskUpdateProps,
} from '#src/tasks/contracts/task-operations.ts';
import { taskLimits } from '#src/tasks/definitions/task-limits/task-limits.ts';
import {
  heldTaskStates,
  openTaskStates,
} from '#src/tasks/definitions/task-states/task-states.ts';
import type { TaskRepository } from '#src/tasks/repositories/tasks/task-repository.ts';

/** Tasks held in memory, with the same rules as the Postgres repository. */
export class InMemoryTasks implements TaskRepository {
  private readonly stored: Map<string, Task>;

  constructor(stored: Map<string, Task>) {
    this.stored = stored;
  }

  async insert(task: NewTask): Promise<Task> {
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
      sessionId: null,
      questionId: null,
      resultArtifactId: null,
      resultArtifactVersion: null,
      answer: null,
      costUsd: null,
      numTurns: null,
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

  async latestDone(threadId: string): Promise<Task | null> {
    const done = this.select(
      (task) => task.threadId === threadId && task.state === 'done',
      'endedAt',
    );
    return done.at(-1) ?? null;
  }

  async offers(benchId: string, limit: number): Promise<Task[]> {
    return this.select(
      (task) => task.benchId === benchId && task.state === 'queued',
      'queuedAt',
    ).slice(0, limit);
  }

  async held(benchId: string): Promise<Task[]> {
    return this.select(
      (task) => task.benchId === benchId && InMemoryTasks.isHeld(task),
      'queuedAt',
    );
  }

  async claim(props: {
    benchId: string;
    taskId: string;
    now: Date;
  }): Promise<TaskClaimResult> {
    const found = this.stored.get(props.taskId);
    if (found?.state !== 'queued' || found.benchId !== props.benchId) {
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
    found.leaseExpiresAt = InMemoryTasks.leaseEnd(props.now);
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
    found.leaseExpiresAt = InMemoryTasks.leaseEnd(props.now);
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
      found.lastSeq = props.seq ?? found.lastSeq;
      found.leaseExpiresAt = InMemoryTasks.leaseEnd(props.now);
    }
    return { kind: 'held', task: structuredClone(found) };
  }

  async finish(props: TaskFinishProps): Promise<TaskLeaseResult> {
    const found = this.stored.get(props.taskId);
    if (found?.claimId !== props.claimId) {
      return { kind: 'lease_lost' };
    }
    if (!InMemoryTasks.isHeld(found)) {
      return { kind: 'held', task: structuredClone(found) };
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
    found.questionId = null;
    found.leaseExpiresAt = null;
    return { kind: 'held', task: structuredClone(found) };
  }

  async requestCancel(taskId: string, now: Date): Promise<Task | null> {
    const found = this.stored.get(taskId);
    if (found === undefined || !InMemoryTasks.isHeld(found)) {
      return null;
    }
    found.cancelRequestedAt ??= now;
    return structuredClone(found);
  }

  async cancelQueued(taskId: string, now: Date): Promise<Task | null> {
    const found = this.stored.get(taskId);
    if (found?.state !== 'queued') {
      return null;
    }
    found.state = 'cancelled';
    found.endedAt = now;
    return structuredClone(found);
  }

  async lapsed(now: Date): Promise<Task[]> {
    return this.select(
      (task) =>
        InMemoryTasks.isHeld(task) &&
        task.leaseExpiresAt !== null &&
        task.leaseExpiresAt < now,
      'leaseExpiresAt',
    );
  }

  async overTime(now: Date): Promise<Task[]> {
    const startedBefore =
      now.getTime() - taskLimits.taskTimeLimitMs - taskLimits.leaseTtlMs;
    return this.select(
      (task) =>
        InMemoryTasks.isHeld(task) &&
        task.startedAt !== null &&
        task.startedAt.getTime() < startedBefore,
      'startedAt',
    );
  }

  async orphaned(): Promise<Task[]> {
    return this.select(
      (task) =>
        task.benchId === null &&
        openTaskStates.some((state) => state === task.state),
      'queuedAt',
    );
  }

  async failBySweep(props: TaskSweepFailureProps): Promise<Task | null> {
    const found = this.stored.get(props.taskId);
    if (
      found === undefined ||
      !openTaskStates.some((state) => state === found.state)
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
    return found?.claimId === props.claimId && InMemoryTasks.isHeld(found)
      ? found
      : undefined;
  }

  private select(
    fits: (task: Task) => boolean,
    orderBy: 'queuedAt' | 'endedAt' | 'leaseExpiresAt' | 'startedAt',
  ): Task[] {
    const time = (task: Task): number => task[orderBy]?.getTime() ?? 0;
    return [...this.stored.values()]
      .filter(fits)
      .sort((left, right) => time(left) - time(right))
      .map((task) => structuredClone(task));
  }

  private static isHeld(task: Task): boolean {
    return heldTaskStates.some((state) => state === task.state);
  }

  private static leaseEnd(now: Date): Date {
    return new Date(now.getTime() + taskLimits.leaseTtlMs);
  }
}
