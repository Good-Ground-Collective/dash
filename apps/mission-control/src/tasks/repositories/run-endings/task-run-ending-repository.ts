import { eq } from 'drizzle-orm';

import type { Transaction } from '#src/platform/services/database/database.ts';
import type { Task } from '#src/tasks/contracts/task.ts';
import type {
  TaskFinishProps,
  TaskUpdateProps,
} from '#src/tasks/contracts/task-operations.ts';
import {
  type RevokedRunEnding,
  RevokedRunEndings,
} from '#src/tasks/definitions/revoked-run-endings/revoked-run-endings.ts';
import { MissionPauses } from '#src/tasks/repositories/tasks/mission-pauses.ts';
import { TaskRows } from '#src/tasks/repositories/tasks/task-rows.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';

/** How a held run stops being its bench's, written in a transaction that has locked its row. */
export interface TaskRunEndingRepository {
  /** A marked chat its bench reported `resumable`: released to carry on later, or cancelled. */
  giveUp(
    transaction: Transaction,
    current: typeof taskTable.$inferSelect,
    report: TaskUpdateProps,
  ): Promise<Task>;
  /** Takes a chat whose credentials were revoked off its bench, keeping its session. */
  release(
    transaction: Transaction,
    current: typeof taskTable.$inferSelect,
    report: { now: Date; sessionId?: string; lastSeq?: number | null },
  ): Promise<Task>;
  /** Ends the task as `ending` says. */
  end(
    transaction: Transaction,
    current: typeof taskTable.$inferSelect,
    props: TaskFinishProps & {
      ending: Exclude<RevokedRunEnding, 'resumable'>;
    },
  ): Promise<Task>;
}

export class DrizzleTaskRunEndingRepository implements TaskRunEndingRepository {
  async giveUp(
    transaction: Transaction,
    current: typeof taskTable.$inferSelect,
    report: TaskUpdateProps,
  ): Promise<Task> {
    const reported = { ...report, lastSeq: report.seq ?? current.lastSeq };
    if (RevokedRunEndings.ofRelease(current) === 'resumable') {
      return this.release(transaction, current, reported);
    }
    const [row] = await transaction
      .update(taskTable)
      .set({
        state: 'cancelled',
        endedAt: report.now,
        sessionId: report.sessionId ?? current.sessionId,
        questionId: null,
        lastSeq: reported.lastSeq,
        lastProgressAt: report.now,
        ...MissionPauses.settledOnRelease(report.now),
      })
      .where(eq(taskTable.id, current.id))
      .returning();
    return TaskRows.task(row ?? current);
  }

  async release(
    transaction: Transaction,
    current: typeof taskTable.$inferSelect,
    report: { now: Date; sessionId?: string; lastSeq?: number | null },
  ): Promise<Task> {
    const [row] = await transaction
      .update(taskTable)
      .set({
        state: 'resumable',
        resumableAt: report.now,
        claimId: null,
        leaseExpiresAt: null,
        questionId: null,
        interruptRequestedAt: null,
        failureReason: 'credentials_revoked',
        failureMessage: null,
        sessionId: report.sessionId ?? current.sessionId,
        lastSeq: report.lastSeq ?? current.lastSeq,
        lastProgressAt: report.now,
        ...MissionPauses.settledOnRelease(report.now),
      })
      .where(eq(taskTable.id, current.id))
      .returning();
    return TaskRows.task(row ?? current);
  }

  async end(
    transaction: Transaction,
    current: typeof taskTable.$inferSelect,
    props: TaskFinishProps & {
      ending: Exclude<RevokedRunEnding, 'resumable'>;
    },
  ): Promise<Task> {
    const state = props.ending === 'as_reported' ? props.outcome : props.ending;
    const [row] = await transaction
      .update(taskTable)
      .set({
        state,
        endedAt: props.now,
        ...DrizzleTaskRunEndingRepository.failureOf(current, props),
        resultArtifactId: props.artifact?.id ?? null,
        resultArtifactVersion: props.artifact?.version ?? null,
        answer: props.answer ?? null,
        costUsd: props.costUsd ?? null,
        numTurns: props.numTurns ?? null,
        sessionId: props.sessionId ?? current.sessionId,
        questionId: null,
        leaseExpiresAt: null,
      })
      .where(eq(taskTable.id, props.taskId))
      .returning();
    return TaskRows.task(row ?? current);
  }

  /** What the ended task records of why. A cancelled one keeps what was recorded when it was asked to cancel. */
  private static failureOf(
    current: typeof taskTable.$inferSelect,
    props: TaskFinishProps & { ending: RevokedRunEnding },
  ) {
    if (props.ending === 'failed') {
      return { failureReason: 'credentials_revoked', failureMessage: null };
    }
    if (props.ending === 'cancelled') {
      return {
        failureReason: current.failureReason,
        failureMessage: current.failureMessage,
      };
    }
    const failed = props.outcome === 'failed';
    return {
      failureReason: failed ? (props.failure?.code ?? 'runner_error') : null,
      failureMessage: failed ? (props.failure?.message ?? null) : null,
    };
  }
}
