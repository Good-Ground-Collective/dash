import { sandboxMarkSchema } from '@dash/integrations-core';

import type { NewTask, Task } from '#src/tasks/contracts/task.ts';
import {
  missionSettingsSchema,
  type TaskMission,
} from '#src/tasks/contracts/task-mission.ts';
import { storedTaskChatSettingsSchema } from '#src/tasks/definitions/task-chat-settings/task-chat-settings.ts';
import { storedTaskNetworkSchema } from '#src/tasks/definitions/task-network/task-network.ts';
import type { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';

type TaskRow = typeof taskTable.$inferSelect;

/**
 * A stored `sandbox` that is neither word reads as `container`, so it never reads as `host` and one
 * bad row does not fail every read it is part of. No bench is offered or claims such a task.
 */
const storedMissionSettingsSchema = missionSettingsSchema.extend({
  sandbox: sandboxMarkSchema.catch('container'),
});

/** A task as the table holds it, read and written. */
export class TaskRows {
  static task(row: TaskRow): Task {
    return {
      id: row.id,
      workspaceId: row.workspaceId,
      threadId: row.threadId,
      parentTaskId: row.parentTaskId,
      origin: row.origin,
      ownerUserId: row.ownerUserId,
      authorUserId: row.authorUserId,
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
      pauseRequestedAt: row.pauseRequestedAt,
      pausedAt: row.pausedAt,
      resumeRequestedAt: row.resumeRequestedAt,
      stopRequestedAt: row.stopRequestedAt,
      stopServedAt: row.stopServedAt,
      credentialsRevokedAt: row.credentialsRevokedAt,
      jiraAccess: row.jiraAccess,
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
      mission: TaskRows.mission(row),
      preparationObjectiveId: row.preparationObjectiveId,
      claudeTokenPinId: row.claudeTokenPinId,
      network: storedTaskNetworkSchema.parse(row.network),
      ...storedTaskChatSettingsSchema.parse(row),
    };
  }

  static values(task: NewTask): typeof taskTable.$inferInsert {
    return {
      workspaceId: task.workspaceId,
      threadId: task.threadId,
      parentTaskId: task.parentTaskId,
      origin: task.origin,
      ownerUserId: task.ownerUserId,
      authorUserId: task.authorUserId ?? task.ownerUserId,
      serviceProfileId: task.benchId,
      benchName: task.benchName,
      agentProfileId: task.agentId,
      kind: task.kind,
      question: task.question,
      repository: task.repository,
      links: task.links,
      queuedAt: task.queuedAt,
      slotWeight: task.slotWeight,
      missionObjectiveId: task.mission?.objectiveId,
      missionScopeKind: task.mission?.scopeKind,
      missionScopeId: task.mission?.scopeId,
      missionSettings: task.mission?.settings,
      preparationObjectiveId: task.preparationObjectiveId,
      claudeTokenPinId: task.claudeTokenPinId,
      network: task.network,
      model: task.model,
      effort: task.effort,
    };
  }

  private static mission(row: TaskRow): TaskMission | null {
    const {
      missionObjectiveId: objectiveId,
      missionScopeKind: scopeKind,
      missionScopeId: scopeId,
      missionSettings: settings,
    } = row;
    return objectiveId === null ||
      scopeKind === null ||
      scopeId === null ||
      settings === null
      ? null
      : {
          objectiveId,
          scopeKind,
          scopeId,
          settings: storedMissionSettingsSchema.parse(settings),
        };
  }
}
