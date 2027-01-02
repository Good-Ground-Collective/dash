import { agentProfileTable } from '#src/agent-profiles/repositories/agent-profiles/agent-profiles-table.ts';
import { SeededFoundingWorkspace } from '#src/workspaces/__tests__/support/seeded-founding-workspace.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import {
  workspaceMemberTable,
  workspaceTable,
} from '#src/workspaces/repositories/workspaces/workspaces-table.ts';
import { and, eq } from 'drizzle-orm';
import pg from 'pg';
import { z } from 'zod';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import { MigrationsFolder } from '#src/platform/__tests__/support/migrations-folder.ts';
import { PostgresDatabase } from '#src/platform/services/database/database.ts';
import { DatabaseTaskClaudeTokens } from '#src/tasks/__tests__/support/claude-tokens/database-task-claude-tokens.ts';
import { TaskClaudeTokens } from '#src/tasks/__tests__/support/claude-tokens/task-claude-tokens.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import type { TaskWorld } from '#src/tasks/__tests__/support/task-world.ts';
import { DrizzleSessionStarters } from '#src/tasks/repositories/session-starters/session-starters.ts';
import { DrizzleBenchSlotRepository } from '#src/tasks/slots/repositories/bench-slots/bench-slot-repository.ts';
import { DrizzleResearchThreadRepository } from '#src/tasks/repositories/research-threads/research-thread-repository.ts';
import { researchThreadTable } from '#src/tasks/repositories/research-threads/research-threads-table.ts';
import { DrizzleTaskChatMessageRepository } from '#src/tasks/repositories/task-chat-messages/task-chat-message-repository.ts';
import { DrizzleTaskSessionOptionsRepository } from '#src/tasks/repositories/task-session-options/task-session-options-repository.ts';
import { taskSessionOptionsTable } from '#src/tasks/repositories/task-session-options/task-session-options-table.ts';
import { DrizzleTaskImageRepository } from '#src/tasks/repositories/task-images/task-image-repository.ts';
import { DrizzleTaskTranscriptRepository } from '#src/tasks/repositories/task-transcript/task-transcript-repository.ts';
import { DrizzleTaskBenchSettingsRepository } from '#src/tasks/repositories/task-bench-settings/task-bench-settings-repository.ts';
import { taskBenchSettingsTable } from '#src/tasks/repositories/task-bench-settings/task-bench-settings-table.ts';
import { DrizzleTaskSettingsRepository } from '#src/tasks/repositories/task-settings/task-settings-repository.ts';
import { taskImageTable } from '#src/tasks/repositories/task-images/task-images-table.ts';
import { taskChatMessageTable } from '#src/tasks/repositories/task-chat-messages/task-chat-messages-table.ts';
import { taskTranscriptEntryTable } from '#src/tasks/repositories/task-transcript/task-transcript-table.ts';
import { taskSettingsTable } from '#src/tasks/repositories/task-settings/task-settings-table.ts';
import { DrizzlePreparationChatRepository } from '#src/tasks/repositories/preparation-chats/preparation-chat-repository.ts';
import { DrizzleMissionRunControlRepository } from '#src/tasks/repositories/tasks/mission-run-control-repository.ts';
import { DrizzleChatTaskRepository } from '#src/tasks/repositories/tasks/chat-task-repository.ts';
import { DrizzleRevokedRunRepository } from '#src/tasks/repositories/revoked-runs/revoked-run-repository.ts';
import { DrizzleTaskRepository } from '#src/tasks/repositories/tasks/task-repository.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';

/** What a reset empties, each before what it refers to. */
const resetTables = [
  taskImageTable,
  taskChatMessageTable,
  taskTranscriptEntryTable,
  taskSessionOptionsTable,
  taskTable,
  researchThreadTable,
  taskSettingsTable,
  taskBenchSettingsTable,
  serviceProfileTable,
  agentProfileTable,
  userTable,
];

const tasksDatabasePropsSchema = z.object({ url: z.url() });

/**
 * A migrated database of its own on the test Postgres, so test files running side by side never reset each other's rows. After each reset it holds Ada with two benches and Grace with one, all in the founding workspace, a second workspace with nothing in it, and no threads, tasks or settings.
 */
export class TasksDatabase implements TaskWorld {
  readonly database: PostgresDatabase;
  readonly threads: DrizzleResearchThreadRepository;
  readonly tasks: DrizzleTaskRepository;
  readonly chatTasks: DrizzleChatTaskRepository;
  readonly preparationChats: DrizzlePreparationChatRepository;
  readonly missionRunControls: DrizzleMissionRunControlRepository;
  readonly settings: DrizzleTaskSettingsRepository;
  readonly transcript: DrizzleTaskTranscriptRepository;
  readonly chatMessages: DrizzleTaskChatMessageRepository;
  readonly images: DrizzleTaskImageRepository;
  readonly sessionOptions: DrizzleTaskSessionOptionsRepository;
  readonly benchSettings: DrizzleTaskBenchSettingsRepository;
  readonly benchSlots: DrizzleBenchSlotRepository;
  readonly claudeTokens: TaskClaudeTokens;
  readonly starters: DrizzleSessionStarters;

  private constructor(props: z.input<typeof tasksDatabasePropsSchema>) {
    const parsed = tasksDatabasePropsSchema.parse(props);
    this.database = new PostgresDatabase({
      url: parsed.url,
      queryTimeoutMilliseconds: 0,
    });
    this.threads = new DrizzleResearchThreadRepository({
      database: this.database,
    });
    this.claudeTokens = new TaskClaudeTokens({
      store: new DatabaseTaskClaudeTokens({ database: this.database }),
    });
    this.tasks = new DrizzleTaskRepository({
      database: this.database,
      claudeTokens: this.claudeTokens.selection,
    });
    this.preparationChats = new DrizzlePreparationChatRepository({
      database: this.database,
    });
    this.chatTasks = new DrizzleChatTaskRepository({
      database: this.database,
    });
    this.missionRunControls = new DrizzleMissionRunControlRepository({
      database: this.database,
    });
    this.settings = new DrizzleTaskSettingsRepository({
      database: this.database,
    });
    this.benchSettings = new DrizzleTaskBenchSettingsRepository({
      database: this.database,
    });
    this.benchSlots = new DrizzleBenchSlotRepository({
      database: this.database,
    });
    this.transcript = new DrizzleTaskTranscriptRepository({
      database: this.database,
    });
    this.chatMessages = new DrizzleTaskChatMessageRepository({
      database: this.database,
    });
    this.images = new DrizzleTaskImageRepository({ database: this.database });
    this.sessionOptions = new DrizzleTaskSessionOptionsRepository({
      database: this.database,
    });
    this.starters = new DrizzleSessionStarters({ database: this.database });
  }

  async benchSettingsSavedBy(benchId: string): Promise<string | null> {
    const [row] = await this.database.system
      .select({ updatedBy: taskBenchSettingsTable.updatedBy })
      .from(taskBenchSettingsTable)
      .where(eq(taskBenchSettingsTable.benchId, benchId));
    return row?.updatedBy ?? null;
  }

  async moveBench(props: {
    benchId: string;
    workspaceId: string;
  }): Promise<void> {
    await this.database.system
      .update(serviceProfileTable)
      .set({ workspaceId: props.workspaceId })
      .where(eq(serviceProfileTable.principalId, props.benchId));
  }

  async leaveWorkspace(userId: string): Promise<void> {
    await this.database.system
      .delete(workspaceMemberTable)
      .where(
        and(
          eq(workspaceMemberTable.workspaceId, foundingWorkspaceId),
          eq(workspaceMemberTable.userId, userId),
        ),
      );
  }

  async revokeRunsOf(props: { userId: string; now: Date }): Promise<void> {
    await new DrizzleRevokedRunRepository({
      database: this.database,
    }).markPersonal(props);
  }

  /** Marks the bench Personal straight in its row, whatever work is waiting on it. */
  async markPersonal(benchId: string): Promise<void> {
    await this.database.system
      .update(serviceProfileTable)
      .set({ personal: true })
      .where(eq(serviceProfileTable.principalId, benchId));
  }

  async removeBench(benchId: string): Promise<void> {
    await this.database.system
      .delete(serviceProfileTable)
      .where(eq(serviceProfileTable.principalId, benchId));
  }

  /** Removes the person's benches first, because a person with benches cannot be deleted. */
  async removeUser(userId: string): Promise<void> {
    await this.database.system
      .delete(serviceProfileTable)
      .where(eq(serviceProfileTable.ownerUserId, userId));
    await this.database.system
      .delete(userTable)
      .where(eq(userTable.id, userId));
  }

  async reset(): Promise<void> {
    const system = this.database.system;
    for (const table of resetTables) {
      await system.delete(table);
    }
    await system.insert(userTable).values([
      { id: taskIds.ada, name: 'Ada', email: 'ada@example.com' },
      { id: taskIds.grace, name: 'Grace', email: 'grace@example.com' },
      {
        id: taskIds.deskBench,
        name: 'Desk bench',
        email: 'desk-bench@example.com',
      },
      {
        id: taskIds.spareBench,
        name: 'Spare bench',
        email: 'spare-bench@example.com',
      },
      {
        id: taskIds.graceBench,
        name: 'Grace bench',
        email: 'grace-bench@example.com',
      },
    ]);
    await SeededFoundingWorkspace.in(this.database);
    await system
      .insert(workspaceTable)
      .values({ id: taskIds.otherWorkspace, name: 'Another team' })
      .onConflictDoNothing();
    await this.seatPeople();
    await system.insert(serviceProfileTable).values([
      {
        principalId: taskIds.deskBench,
        ownerUserId: taskIds.ada,
        workspaceId: foundingWorkspaceId,
        benchId: 'desk-bench',
        description: 'The desk machine',
      },
      {
        principalId: taskIds.spareBench,
        ownerUserId: taskIds.ada,
        workspaceId: foundingWorkspaceId,
        benchId: 'spare-bench',
        description: 'Another desk',
      },
      {
        principalId: taskIds.graceBench,
        ownerUserId: taskIds.grace,
        workspaceId: foundingWorkspaceId,
        benchId: 'grace-bench',
        description: 'Grace’s desk',
      },
    ]);
  }

  async close(): Promise<void> {
    await this.database.close();
  }

  private async seatPeople(): Promise<void> {
    await this.database.system.insert(workspaceMemberTable).values(
      [taskIds.ada, taskIds.grace].map((userId) => ({
        workspaceId: foundingWorkspaceId,
        userId,
        role: 'member' as const,
      })),
    );
  }

  /** Creates `name` on the server at `serverUrl` when it is missing, and migrates it. */
  static async open(props: {
    serverUrl: string;
    name: string;
  }): Promise<TasksDatabase> {
    const server = new pg.Client({ connectionString: props.serverUrl });
    await server.connect();
    try {
      const existing = await server.query(
        'select 1 from pg_database where datname = $1',
        [props.name],
      );
      if (existing.rowCount === 0) {
        await server.query(`create database "${props.name}"`);
      }
    } finally {
      await server.end();
    }

    const url = new URL(props.serverUrl);
    url.pathname = `/${props.name}`;
    const opened = new TasksDatabase({ url: url.toString() });
    await opened.database.migrate({
      migrationsFolder: MigrationsFolder.path(),
    });
    return opened;
  }
}
