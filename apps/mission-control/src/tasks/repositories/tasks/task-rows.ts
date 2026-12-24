import type { Task } from '#src/tasks/contracts/task.ts';
import type { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';

type TaskRow = typeof taskTable.$inferSelect;

/** A task as the table holds it. */
export class TaskRows {
  static task(row: TaskRow): Task {
    return {
      id: row.id,
      threadId: row.threadId,
      parentTaskId: row.parentTaskId,
      origin: row.origin,
      ownerUserId: row.ownerUserId,
      benchId: row.serviceProfileId,
      benchName: row.benchName,
      agentId: row.agentProfileId,
      claudeTokenId: row.claudeTokenId,
      kind: row.kind,
      question: row.question,
      repository: row.repository,
      links: row.links,
      state: row.state,
      failureReason: row.failureReason,
      failureMessage: row.failureMessage,
      claimId: row.claimId,
      leaseExpiresAt: row.leaseExpiresAt,
      claimedAt: row.claimedAt,
      startedAt: row.startedAt,
      endedAt: row.endedAt,
      cancelRequestedAt: row.cancelRequestedAt,
      interruptRequestedAt: row.interruptRequestedAt,
      resumableAt: row.resumableAt,
      sessionId: row.sessionId,
      questionId: row.questionId,
      resultArtifactId: row.resultArtifactId,
      resultArtifactVersion: row.resultArtifactVersion,
      answer: row.answer,
      costUsd: row.costUsd,
      numTurns: row.numTurns,
      lastProgressAt: row.lastProgressAt,
      lastSeq: row.lastSeq,
      queuedAt: row.queuedAt,
      slotWeight: row.slotWeight,
    };
  }
}
