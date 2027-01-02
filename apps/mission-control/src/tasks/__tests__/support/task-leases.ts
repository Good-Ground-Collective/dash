import { randomUUID } from 'node:crypto';

import { macOperatingSystem } from '#src/benches/definitions/bench-operating-system/bench-operating-system.ts';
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
import { RevokedRunEndings } from '#src/tasks/definitions/revoked-run-endings/revoked-run-endings.ts';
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
   * queued for that bench and of the bench's workspace, is not a chat, an agent task or a task with
   * no agent for a bench that does not run them, is not a mission on the host for a bench that is
   * no Mac, and is not paused without an unacknowledged owner message among `messages`. The weight
   * limit applies only when `maxSlotWeight` is given.
   */
  static isClaimableBy(
    task: Task,
    claim: Pick<
      TaskClaimProps,
      'benchId' | 'chat' | 'agents' | 'personal' | 'os'
    > &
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
      !(
        task.mission?.settings.sandbox === 'host' &&
        claim.os !== macOperatingSystem
      ) &&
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
      credentialsRevokedAt: null,
      jiraAccess: null,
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

  /** Renews the lease, unless the task's credentials were revoked. */
  static extend(task: Task, now: Date): void {
    if (task.credentialsRevokedAt === null) {
      task.leaseExpiresAt = TaskLeases.leaseEnd(now);
    }
  }

  static isRevokedChat(task: Task): boolean {
    return task.kind === 'chat' && task.credentialsRevokedAt !== null;
  }

  /** Records that the task ends because its starter's credentials are gone, marking it while it is held. */
  static recordRevocation(task: Task, now: Date): void {
    if (TaskLeases.isHeld(task)) {
      task.credentialsRevokedAt ??= now;
    }
    task.failureReason = 'credentials_revoked';
  }

  static clearRevocation(task: Task): void {
    task.credentialsRevokedAt = null;
    task.failureReason = null;
    task.failureMessage = null;
  }

  static start(task: Task, claim: { claudeTokenId: string; now: Date }): void {
    task.state = 'running';
    task.claudeTokenId = claim.claudeTokenId;
    task.claimId = randomUUID();
    task.jiraAccess = null;
    TaskLeases.clearRevocation(task);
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
    if (released && task.credentialsRevokedAt !== null) {
      TaskLeases.giveUp(task, update);
      return;
    }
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
    TaskLeases.extend(task, update.now);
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
    const ending =
      task.credentialsRevokedAt === null
        ? 'as_reported'
        : RevokedRunEndings.ofFinish(task, finish);
    if (ending === 'resumable') {
      TaskLeases.release(task, finish);
      return;
    }

    task.state = ending === 'as_reported' ? finish.outcome : ending;
    task.endedAt = finish.now;
    if (ending === 'failed') {
      task.failureReason = 'credentials_revoked';
      task.failureMessage = null;
    } else if (ending === 'as_reported') {
      const failed = finish.outcome === 'failed';
      task.failureReason = failed
        ? (finish.failure?.code ?? 'runner_error')
        : null;
      task.failureMessage = failed ? (finish.failure?.message ?? null) : null;
    }
    task.resultArtifactId = finish.artifact?.id ?? null;
    task.resultArtifactVersion = finish.artifact?.version ?? null;
    task.answer = finish.answer ?? null;
    task.costUsd = finish.costUsd ?? null;
    task.numTurns = finish.numTurns ?? null;
    task.sessionId = finish.sessionId ?? task.sessionId;
    task.questionId = null;
    task.leaseExpiresAt = null;
  }

  static fail(task: Task, sweep: TaskSweepFailureProps): void {
    const marked =
      sweep.reason !== 'bench_removed' &&
      task.credentialsRevokedAt !== null &&
      TaskLeases.isHeld(task);
    const cancelled = marked && task.cancelRequestedAt !== null;
    const state = cancelled ? 'cancelled' : sweep.state;
    if (!marked) {
      task.failureReason = sweep.reason;
    } else if (state === 'cancelled') {
      task.failureReason ??= sweep.reason;
    } else {
      task.failureReason = 'credentials_revoked';
    }
    task.state = state;
  }

  /** Whether the task is still open and as the sweep saw it, so the sweep may still fail it. */
  static isAsSwept(
    task: Task,
    guard: Pick<
      TaskSweepFailureProps,
      'onlyIfState' | 'lastProgressAt' | 'leaseExpiredBefore' | 'reason'
    >,
  ): boolean {
    return (
      openTaskStates.some((state) => state === task.state) &&
      !(
        guard.reason !== 'bench_removed' &&
        TaskLeases.isHeld(task) &&
        TaskLeases.isRevokedChat(task)
      ) &&
      (guard.onlyIfState === undefined || task.state === guard.onlyIfState) &&
      (guard.lastProgressAt === undefined ||
        (task.lastProgressAt?.getTime() ?? null) ===
          (guard.lastProgressAt?.getTime() ?? null)) &&
      !TaskLeases.leaseRenewedSince(task, guard)
    );
  }

  private static giveUp(task: Task, update: TaskUpdateProps): void {
    if (RevokedRunEndings.ofRelease(task) === 'resumable') {
      TaskLeases.release(task, update);
      return;
    }
    task.state = 'cancelled';
    task.endedAt = update.now;
    task.sessionId = update.sessionId ?? task.sessionId;
    task.questionId = null;
    task.lastSeq = update.seq ?? task.lastSeq;
    task.lastProgressAt = update.now;
    TaskLeases.settlePauseOnRelease(task, update.now);
  }

  private static release(
    task: Task,
    report: { now: Date; sessionId?: string; seq?: number },
  ): void {
    task.state = 'resumable';
    task.resumableAt = report.now;
    task.claimId = null;
    task.leaseExpiresAt = null;
    task.questionId = null;
    task.interruptRequestedAt = null;
    task.failureReason = 'credentials_revoked';
    task.failureMessage = null;
    task.sessionId = report.sessionId ?? task.sessionId;
    task.lastSeq = report.seq ?? task.lastSeq;
    task.lastProgressAt = report.now;
    TaskLeases.settlePauseOnRelease(task, report.now);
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
