import { z } from 'zod';

import { MessageDefinition } from '#src/envelope/message-definition.js';
import { taskFields as fields } from '#src/messages/task/task-fields.js';

/** Dash hands a bench the task it claimed, with the thread's earlier turns and its limits. */
export const taskAssigned = new MessageDefinition({
  kind: 'task.assigned',
  version: '1.7',
  payload: z.object({
    taskId: fields.taskId,
    claimId: fields.claimId,
    threadId: fields.threadId,
    parentTaskId: fields.parentTaskId,
    ownerId: fields.ownerId,
    kind: fields.kind,
    question: fields.question,
    earlier: fields.earlier,
    links: fields.links,
    repository: fields.repository,
    leaseExpiresAt: fields.leaseExpiresAt,
    limits: fields.limits,
    queuedAt: fields.queuedAt,
    resumeSessionId: fields.resumeSessionId,
    agentId: fields.agentId,
    work: fields.work,
    sandbox: fields.sandbox,
    network: fields.network,
    model: fields.model,
    effort: fields.effort,
    mission: fields.mission,
    slots: fields.slots,
  }),
});

/** A bench reports a state change. Each one renews the lease. */
export const taskUpdate = new MessageDefinition({
  kind: 'task.update',
  version: '1.2',
  payload: z.object({
    taskId: fields.taskId,
    claimId: fields.claimId,
    state: fields.state,
    sessionId: fields.sessionId,
    questionId: fields.questionId,
    summary: fields.summary,
    seq: fields.seq,
    rateLimit: fields.rateLimit,
  }),
});

/** A bench reports how a task ended. Sent once, and safe to send again. */
export const taskResult = new MessageDefinition({
  kind: 'task.result',
  version: '1.0',
  payload: z.object({
    taskId: fields.taskId,
    claimId: fields.claimId,
    outcome: fields.outcome,
    failure: fields.failure,
    sessionId: fields.sessionId,
    artifactId: fields.artifactId,
    artifactVersion: fields.artifactVersion,
    answer: fields.answer,
    startedAt: fields.startedAt,
    endedAt: fields.endedAt,
    costUsd: fields.costUsd,
    numTurns: fields.numTurns,
  }),
});

export type TaskAssigned = z.infer<typeof taskAssigned.schema>;
export type TaskUpdate = z.infer<typeof taskUpdate.schema>;
export type TaskResult = z.infer<typeof taskResult.schema>;
