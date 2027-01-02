import { and, desc, eq, inArray, isNotNull, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';

import type { Database } from '#src/platform/services/database/database.ts';
import type {
  ChatModels,
  SessionOptions,
} from '#src/tasks/contracts/session-options/session-options.ts';
import { heldTaskStates } from '#src/tasks/definitions/task-states/task-states.ts';
import { taskSessionOptionsTable } from '#src/tasks/repositories/task-session-options/task-session-options-table.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';

const drizzleTaskSessionOptionsRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

/** The chat whose lists are read. */
const askingChat = alias(taskTable, 'asking_chat');

/** The chat that sent a report. */
const reportingChat = alias(taskTable, 'reporting_chat');

const ownReport = eq(reportingChat.id, askingChat.id);

const sameRepository = sql`${reportingChat.repository} is not distinct from ${askingChat.repository}`;

/**
 * Whether the reporting chat runs with what the asking one would: the same workspace, bench and
 * agent, and with no agent the same starter, whose account and plugins the run uses. A removed
 * bench is `null`, which equals nothing.
 */
const comparableChat = and(
  eq(reportingChat.workspaceId, askingChat.workspaceId),
  eq(reportingChat.serviceProfileId, askingChat.serviceProfileId),
  sql`${reportingChat.agentProfileId} is not distinct from ${askingChat.agentProfileId}`,
  or(
    isNotNull(askingChat.agentProfileId),
    eq(reportingChat.ownerUserId, askingChat.ownerUserId),
  ),
);

export interface TaskSessionOptionsRepository {
  /**
   * Stores what the chat's session reported at `now`, replacing the report before, and answers
   * `true`. Answers `false` and changes nothing unless the task is held under `claimId`.
   * `workspaceId` is the task's.
   */
  store(props: {
    workspaceId: string;
    taskId: string;
    claimId: string;
    options: SessionOptions;
    now: Date;
  }): Promise<boolean>;
  /**
   * The models of the chat's own report, or, when it has none, of the newest report of a comparable
   * chat, preferring one in the same repository, and empty when there is neither. `currentModel` is
   * the chat's own report's, and `null` without one. A comparable chat is of the same workspace,
   * bench and agent, and with no agent also of the same starter. A chat that is not in the workspace
   * has no models.
   */
  models(props: { workspaceId: string; taskId: string }): Promise<ChatModels>;
  /**
   * The commands of the chat's own report, or, when it has none, of the newest report of a
   * comparable chat in the same repository, and empty when there is neither. A chat that is not in
   * the workspace has no commands.
   */
  commands(props: {
    workspaceId: string;
    taskId: string;
  }): Promise<SessionOptions['commands']>;
}

export class DrizzleTaskSessionOptionsRepository implements TaskSessionOptionsRepository {
  private readonly database: Database;

  constructor(
    props: z.input<typeof drizzleTaskSessionOptionsRepositoryPropsSchema>,
  ) {
    this.database =
      drizzleTaskSessionOptionsRepositoryPropsSchema.parse(props).database;
  }

  async store(props: {
    workspaceId: string;
    taskId: string;
    claimId: string;
    options: SessionOptions;
    now: Date;
  }): Promise<boolean> {
    const report = { ...props.options, reportedAt: props.now };

    return this.database.inWorkspace(props.workspaceId, async (transaction) => {
      const [held] = await transaction
        .select({ id: taskTable.id })
        .from(taskTable)
        .where(
          and(
            eq(taskTable.id, props.taskId),
            eq(taskTable.claimId, props.claimId),
            inArray(taskTable.state, heldTaskStates),
          ),
        )
        .for('update');
      if (held === undefined) {
        return false;
      }

      await transaction
        .insert(taskSessionOptionsTable)
        .values({
          taskId: props.taskId,
          workspaceId: props.workspaceId,
          ...report,
        })
        .onConflictDoUpdate({
          target: taskSessionOptionsTable.taskId,
          set: report,
        });
      return true;
    });
  }

  async models(props: {
    workspaceId: string;
    taskId: string;
  }): Promise<ChatModels> {
    const [row] = await this.database.inWorkspace(
      props.workspaceId,
      (transaction) =>
        transaction
          .select({
            reportingTaskId: reportingChat.id,
            models: taskSessionOptionsTable.models,
            currentModel: taskSessionOptionsTable.currentModel,
          })
          .from(askingChat)
          .innerJoin(reportingChat, or(ownReport, comparableChat))
          .innerJoin(
            taskSessionOptionsTable,
            eq(taskSessionOptionsTable.taskId, reportingChat.id),
          )
          .where(
            and(
              eq(askingChat.id, props.taskId),
              eq(askingChat.workspaceId, props.workspaceId),
            ),
          )
          .orderBy(
            desc(ownReport),
            desc(sameRepository),
            desc(taskSessionOptionsTable.reportedAt),
          )
          .limit(1),
    );

    return {
      models: row?.models ?? [],
      currentModel:
        row?.reportingTaskId === props.taskId ? row.currentModel : null,
    };
  }

  async commands(props: {
    workspaceId: string;
    taskId: string;
  }): Promise<SessionOptions['commands']> {
    const [row] = await this.database.inWorkspace(
      props.workspaceId,
      (transaction) =>
        transaction
          .select({ commands: taskSessionOptionsTable.commands })
          .from(askingChat)
          .innerJoin(
            reportingChat,
            or(ownReport, and(comparableChat, sameRepository)),
          )
          .innerJoin(
            taskSessionOptionsTable,
            eq(taskSessionOptionsTable.taskId, reportingChat.id),
          )
          .where(
            and(
              eq(askingChat.id, props.taskId),
              eq(askingChat.workspaceId, props.workspaceId),
            ),
          )
          .orderBy(desc(ownReport), desc(taskSessionOptionsTable.reportedAt))
          .limit(1),
    );

    return row?.commands ?? [];
  }
}
