import { randomUUID } from 'node:crypto';

import { taskAssigned } from '@good-ground-collective/agentic-communication-standards';
import type { z } from 'zod';

import type { Task, TaskBenchLimits } from '#src/tasks/contracts/task.ts';
import { taskLimits } from '#src/tasks/definitions/task-limits/task-limits.ts';
import { TaskLeaseLostError } from '#src/tasks/errors.ts';
import type { EarlierTurn } from '#src/tasks/services/bench-task-queue/earlier-turns.ts';

export type TaskAssignedMessage = z.infer<typeof taskAssigned.schema>;

/** What a bench is told when it claims a task, with the limits of its own bench in seconds. A chat claimed again carries the session its earlier runner left, so the bench resumes it. */
export class TaskAssignment {
  /**
   * The `task.assigned` message for a task just claimed, checked against the standards schema. Rejects with `TaskLeaseLostError` for a task that holds no claim.
   *
   * `limits.maxRunSeconds` is the research-task time limit and never ends a chat. A chat is bounded by `silenceLimitSeconds` and `idleTimeoutSeconds`, which only chats carry.
   */
  static message(props: {
    task: Task;
    earlier: readonly EarlierTurn[];
    limits: TaskBenchLimits;
    now: Date;
  }): TaskAssignedMessage {
    const { task, limits } = props;
    const isChat = task.kind === 'chat';
    if (task.claimId === null || task.leaseExpiresAt === null) {
      throw new TaskLeaseLostError({ taskId: task.id });
    }

    return taskAssigned.schema.parse({
      schemaVersion: taskAssigned.version,
      kind: taskAssigned.kind,
      id: randomUUID(),
      emittedAt: props.now.toISOString(),
      payload: {
        taskId: task.id,
        claimId: task.claimId,
        threadId: task.threadId,
        parentTaskId: task.parentTaskId ?? undefined,
        ownerId: task.ownerUserId,
        kind: task.kind,
        question: task.question,
        earlier: props.earlier,
        links: task.links,
        repository: task.repository ?? undefined,
        leaseExpiresAt: task.leaseExpiresAt.toISOString(),
        limits: {
          maxRunSeconds: limits.taskTimeLimitMinutes * 60,
          permissionWaitSeconds: taskLimits.permissionWaitMs / 1000,
          silenceLimitSeconds: isChat
            ? limits.chatSilenceLimitMinutes * 60
            : undefined,
          idleTimeoutSeconds: isChat
            ? limits.chatIdleTimeoutMinutes * 60
            : undefined,
        },
        queuedAt: task.queuedAt.toISOString(),
        resumeSessionId:
          task.kind === 'chat' ? (task.sessionId ?? undefined) : undefined,
        agentId: task.agentId ?? undefined,
        work: task.agentId === null ? 'personal' : 'agent',
        sandbox: task.mission?.settings.sandbox ?? 'container',
        network: task.network,
        model: task.model ?? undefined,
        effort: task.effort ?? undefined,
        ...TaskAssignment.missionFields(task),
      },
    });
  }

  private static missionFields(task: Task) {
    const { mission } = task;
    if (mission === null) {
      return {};
    }
    return {
      mission: {
        scope: mission.scopeKind,
        id: mission.scopeId,
        ticketsInFlight: mission.settings.ticketsInFlight,
      },
      slots: task.slotWeight,
    } satisfies Pick<TaskAssignedMessage['payload'], 'mission' | 'slots'>;
  }
}
