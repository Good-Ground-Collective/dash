import { randomUUID } from 'node:crypto';

import type { Task } from '#src/tasks/contracts/task.ts';
import type { ChatMessage } from '#src/tasks/contracts/task-transcript.ts';
import type {
  TaskClaimProps,
  TaskFinishProps,
  TaskOfferOptions,
  TaskSweepFailureProps,
  TaskUpdateProps,
} from '#src/tasks/contracts/task-operations.ts';
import { taskLimits } from '#src/tasks/definitions/task-limits/task-limits.ts';
import {
  heldTaskStates,
  openTaskStates,
  unheldTaskStates,
} from '#src/tasks/definitions/task-states/task-states.ts';

/** The lease rules the in-memory tasks apply as the database does. */
export class TaskLeases {
  static isHeld(task: Task): boolean {
    return heldTaskStates.some((state) => state === task.state);
  }

  /** Whether the owner may cancel the task at once, because no bench holds it. */
  static isUnheldAndOpen(task: Task): boolean {
    return unheldTaskStates.some((state) => state === task.state);
  }

  /**
   * Decides both whether the bench may be offered the task and whether it may claim it: the task is
   * queued for that bench and of the bench's workspace, is not a chat, an agent task or a task with no
   * agent for a bench that does not run them, and is not paused without an unacknowledged owner message among
   * `messages`. The weight limit applies only when `maxSlotWeight` is given.
   */
  static isClaimableBy(
    task: Task,
    claim: Pick<TaskClaimProps, 'benchId' | 'chat' | 'agents' | 'personal'> &
      Pick<TaskOfferOptions, 'maxSlotWeight'> & {
        benchWorkspaceId: string | null;
      },
    messages: readonly ChatMessage[],
  ): boolean {
    const keptPaused =
      task.pausedAt !== null &&
      task.resumeRequestedAt === null &&
      !messages.some(
        (message) => message.taskId === task.id && message.ackedAt === null,
      );

    return (
      task.slotWeight <= (claim.maxSlotWeight ?? Infinity) &&
      task.state === 'queued' &&
      task.benchId === claim.benchId &&
      task.workspaceId === claim.benchWorkspaceId &&
      !(claim.chat === false && task.kind === 'chat') &&
      !(claim.agents === false && task.agentId !== null) &&
      !(claim.personal === false && task.agentId === null) &&
      !keptPaused
    );
  }

  /** What a task holds before any bench has claimed it. */
  static unclaimed() {
    return {
      state: 'queued',
      claudeTokenId: null,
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
      pauseRequestedAt: null,
      pausedAt: null,
      resumeRequestedAt: null,
      stopRequestedAt: null,
      stopServedAt: null,
      sessionId: null,
      questionId: null,
      resultArtifactId: null,
      resultArtifactVersion: null,
      answer: null,
      costUsd: null,
      numTurns: null,
      lastProgressAt: null,
      lastSeq: null,
    } satisfies Partial<Task>;
  }

  static leaseEnd(now: Date): Date {
    return new Date(now.getTime() + taskLimits.leaseTtlMs);
  }

  static start(task: Task, claim: { claudeTokenId: string; now: Date }): void {
    task.state = 'running';
    task.claudeTokenId = claim.claudeTokenId;
    task.claimId = randomUUID();
    task.claimedAt = claim.now;
    task.startedAt = claim.now;
    task.lastProgressAt = claim.now;
    task.stopServedAt = null;
    task.pauseRequestedAt ??=
      task.resumeRequestedAt === null ? task.pausedAt : null;
    task.leaseExpiresAt = TaskLeases.leaseEnd(claim.now);
  }

  static applyUpdate(task: Task, update: TaskUpdateProps): void {
    const released = update.state === 'resumable';
    const cancelledMission =
      task.mission !== null && task.cancelRequestedAt !== null;
    const stopped =
      released && (task.stopRequestedAt !== null || cancelledMission);
    task.state = stopped ? 'cancelled' : update.state;
    task.endedAt = stopped ? update.now : task.endedAt;
    task.sessionId = update.sessionId ?? task.sessionId;
    task.questionId =
      update.state === 'waiting_on_you' ? (update.questionId ?? null) : null;
    task.resumableAt = released && !stopped ? update.now : null;
    task.lastSeq = update.seq ?? task.lastSeq;
    task.lastProgressAt = update.now;
    task.leaseExpiresAt = TaskLeases.leaseEnd(update.now);
    if (released) {
      TaskLeases.settlePauseOnRelease(task, update.now);
    }
  }

  /** A pause the releasing bench never heard takes effect as the mission leaves it. */
  static settlePauseOnRelease(task: Task, now: Date): void {
    if (task.pauseRequestedAt !== null) {
      task.pausedAt ??= now;
      task.pauseRequestedAt = null;
    }
  }

  static end(task: Task, finish: TaskFinishProps): void {
    const failed = finish.outcome === 'failed';
    task.state = finish.outcome;
    task.endedAt = finish.now;
    task.failureReason = failed
      ? (finish.failure?.code ?? 'runner_error')
      : null;
    task.failureMessage = failed ? (finish.failure?.message ?? null) : null;
    task.resultArtifactId = finish.artifact?.id ?? null;
    task.resultArtifactVersion = finish.artifact?.version ?? null;
    task.answer = finish.answer ?? null;
    task.costUsd = finish.costUsd ?? null;
    task.numTurns = finish.numTurns ?? null;
    task.sessionId = finish.sessionId ?? task.sessionId;
    task.questionId = null;
    task.leaseExpiresAt = null;
  }

  /** Whether the task is still open and as the sweep saw it, so the sweep may still fail it. */
  static isAsSwept(
    task: Task,
    guard: Pick<
      TaskSweepFailureProps,
      'onlyIfState' | 'lastProgressAt' | 'leaseExpiredBefore'
    >,
  ): boolean {
    return (
      openTaskStates.some((state) => state === task.state) &&
      (guard.onlyIfState === undefined || task.state === guard.onlyIfState) &&
      (guard.lastProgressAt === undefined ||
        (task.lastProgressAt?.getTime() ?? null) ===
          (guard.lastProgressAt?.getTime() ?? null)) &&
      !TaskLeases.leaseRenewedSince(task, guard)
    );
  }

  /** Whether the task's lease now ends later than the sweep saw, so the bench renewed it since. */
  private static leaseRenewedSince(
    task: Task,
    guard: Pick<TaskSweepFailureProps, 'leaseExpiredBefore'>,
  ): boolean {
    return (
      guard.leaseExpiredBefore !== undefined &&
      !(
        task.leaseExpiresAt !== null &&
        task.leaseExpiresAt < guard.leaseExpiredBefore
      )
    );
  }
}
