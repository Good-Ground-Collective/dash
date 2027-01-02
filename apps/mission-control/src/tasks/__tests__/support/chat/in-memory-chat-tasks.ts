import { z } from 'zod';

import type { Task } from '#src/tasks/contracts/task.ts';
import type {
  BenchPlace,
  TaskCancelProps,
} from '#src/tasks/contracts/task-operations.ts';
import { openTaskStates } from '#src/tasks/definitions/task-states/task-states.ts';
import { TaskLeases } from '#src/tasks/__tests__/support/task-leases.ts';
import type { ChatTaskRepository } from '#src/tasks/repositories/tasks/chat-task-repository.ts';

const inMemoryChatTasksPropsSchema = z.object({
  stored: z.custom<Map<string, Task>>((value) => value instanceof Map),
  benchOwners: z.custom<ReadonlyMap<string, string>>(
    (value) => value instanceof Map,
  ),
});

/** The chat side of the stored tasks in memory, with the same rules as the Postgres repository. */
export class InMemoryChatTasks implements ChatTaskRepository {
  private readonly stored: Map<string, Task>;
  private readonly benchOwners: ReadonlyMap<string, string>;

  constructor(props: z.input<typeof inMemoryChatTasksPropsSchema>) {
    const parsed = inMemoryChatTasksPropsSchema.parse(props);
    this.stored = parsed.stored;
    this.benchOwners = parsed.benchOwners;
  }

  async requestInterrupt(props: TaskCancelProps): Promise<Task | null> {
    const found = this.stored.get(props.taskId);
    if (
      found?.workspaceId !== props.workspaceId ||
      found.kind !== 'chat' ||
      !TaskLeases.isHeld(found) ||
      found.claimId === null
    ) {
      return null;
    }
    found.interruptRequestedAt = props.now;
    return structuredClone(found);
  }

  async takeInterrupt(props: {
    workspaceId: string;
    taskId: string;
    claimId: string;
  }): Promise<boolean> {
    const found = this.stored.get(props.taskId);
    if (
      found?.workspaceId !== props.workspaceId ||
      found.claimId !== props.claimId ||
      found.interruptRequestedAt === null
    ) {
      return false;
    }
    found.interruptRequestedAt = null;
    return true;
  }

  async resume(props: {
    workspaceId: string;
    taskId: string;
  }): Promise<Task | null> {
    const found = this.stored.get(props.taskId);
    if (
      found?.workspaceId !== props.workspaceId ||
      found.kind !== 'chat' ||
      found.state !== 'resumable'
    ) {
      return null;
    }
    found.state = 'queued';
    found.claimId = null;
    found.leaseExpiresAt = null;
    found.resumableAt = null;
    found.interruptRequestedAt = null;
    found.jiraAccess = null;
    TaskLeases.clearRevocation(found);
    return structuredClone(found);
  }

  async releaseLapsed(props: {
    taskId: string;
    leaseExpiredBefore: Date;
    now: Date;
  }): Promise<Task | null> {
    const found = this.stored.get(props.taskId);
    if (
      found === undefined ||
      (found.mission === null && !TaskLeases.isRevokedChat(found)) ||
      !TaskLeases.isHeld(found) ||
      found.leaseExpiresAt === null ||
      found.leaseExpiresAt >= props.leaseExpiredBefore
    ) {
      return null;
    }
    const ending =
      found.stopRequestedAt !== null || found.cancelRequestedAt !== null;
    found.state = ending ? 'cancelled' : 'resumable';
    if (found.credentialsRevokedAt !== null && !ending) {
      found.failureReason = 'credentials_revoked';
    }
    found.endedAt = ending ? props.now : null;
    found.resumableAt = ending ? null : props.now;
    found.claimId = null;
    found.leaseExpiresAt = null;
    found.questionId = null;
    found.interruptRequestedAt = null;
    TaskLeases.settlePauseOnRelease(found, props.now);
    return structuredClone(found);
  }

  async resumableMissions(): Promise<Task[]> {
    return [...this.stored.values()]
      .filter((task) => task.state === 'resumable' && task.mission !== null)
      .sort(
        (left, right) =>
          (left.resumableAt?.getTime() ?? 0) -
          (right.resumableAt?.getTime() ?? 0),
      )
      .map((task) => structuredClone(task));
  }

  async resumableBefore(cutoff: Date): Promise<Task[]> {
    return [...this.stored.values()]
      .filter(
        (task) =>
          task.state === 'resumable' &&
          task.mission === null &&
          task.resumableAt !== null &&
          task.resumableAt < cutoff,
      )
      .sort(
        (left, right) =>
          (left.resumableAt?.getTime() ?? 0) -
          (right.resumableAt?.getTime() ?? 0),
      )
      .map((task) => structuredClone(task));
  }

  async closeIdle(props: {
    taskId: string;
    resumableBefore: Date;
    now: Date;
  }): Promise<Task | null> {
    const found = this.stored.get(props.taskId);
    if (
      found?.state !== 'resumable' ||
      found.mission !== null ||
      found.resumableAt === null ||
      found.resumableAt >= props.resumableBefore
    ) {
      return null;
    }
    found.state = 'done';
    TaskLeases.clearRevocation(found);
    found.endedAt = props.now;
    found.claimId = null;
    found.leaseExpiresAt = null;
    found.questionId = null;
    return structuredClone(found);
  }

  async openForSession(props: {
    benchOwnerUserId: string;
    sessionId: string;
  }): Promise<Task[]> {
    return [...this.stored.values()]
      .filter(
        (task) =>
          task.benchId !== null &&
          this.benchOwners.get(task.benchId) === props.benchOwnerUserId &&
          task.sessionId === props.sessionId &&
          openTaskStates.some((state) => state === task.state),
      )
      .sort((left, right) => left.queuedAt.getTime() - right.queuedAt.getTime())
      .map((task) => structuredClone(task));
  }

  async openForBench(bench: BenchPlace): Promise<Task[]> {
    return [...this.stored.values()]
      .filter(
        (task) =>
          task.workspaceId === bench.workspaceId &&
          task.benchId === bench.benchId &&
          task.kind === 'chat' &&
          openTaskStates.some((state) => state === task.state),
      )
      .sort((left, right) => left.queuedAt.getTime() - right.queuedAt.getTime())
      .map((task) => structuredClone(task));
  }
}
