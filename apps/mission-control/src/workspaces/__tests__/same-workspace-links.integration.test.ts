import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import { agentProfileBenchTable } from '#src/agent-profiles/repositories/agent-profile-benches/agent-profile-benches-table.ts';
import { artifactQuestionTable } from '#src/artifacts/repositories/artifact-question-links/artifact-questions-table.ts';
import { DatabaseBeforeMigration } from '#src/platform/__tests__/support/database-before-migration.ts';
import { MigratedTestDatabase } from '#src/platform/__tests__/support/migrated-test-database.ts';
import { MigrationsFolder } from '#src/platform/__tests__/support/migrations-folder.ts';
import type { PostgresDatabase } from '#src/platform/services/database/database.ts';
import { agentQuestionTable } from '#src/questions/repositories/agent-questions/agent-questions-table.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';
import { CrossingLinks } from '#src/workspaces/__tests__/support/same-workspace/crossing-links.ts';
import { Refusal } from '#src/workspaces/__tests__/support/same-workspace/refusal.ts';
import { TwoWorkspaces } from '#src/workspaces/__tests__/support/same-workspace/two-workspaces.ts';

const databaseUrl = inject('databaseUrl');
const { OWN: own, OTHER: other } = TwoWorkspaces;

describe.skipIf(databaseUrl === null)(
  'the upgrade to same-workspace links',
  () => {
    let database: PostgresDatabase;
    const upgrade = () =>
      database.migrate({ migrationsFolder: MigrationsFolder.path() });

    beforeAll(async () => {
      database = await DatabaseBeforeMigration.create({
        serverUrl: databaseUrl ?? '',
        name: 'dash_test_same_workspace_upgrade',
        migration: 'same_workspace_foreign_keys',
      });
      await TwoWorkspaces.store(database);
    });

    afterAll(async () => {
      await database.close();
    });

    it.each(CrossingLinks.ALL)(
      'stops on a $column that crosses workspaces',
      async ({ column, cross, undo }) => {
        await database.system.execute(cross);

        await expect(upgrade()).rejects.toMatchObject(
          Refusal.saying(`1 rows of ${column} cross workspaces`),
        );
        await database.system.execute(undo);
      },
    );

    it('runs when every link stays in its workspace', async () => {
      await expect(upgrade()).resolves.toBeUndefined();
    });
  },
);

const task = {
  id: 'b0000000-0000-4000-8000-000000000001',
  workspaceId: own.workspace,
  threadId: own.task,
  origin: 'follow_up' as const,
  ownerUserId: own.bench,
  benchName: 'bench',
  kind: 'research',
  question: 'And then?',
};

/** The migrated database the writes below go into, holding both workspaces. */
class LinkedDatabase {
  static async open(): Promise<PostgresDatabase> {
    const database = await MigratedTestDatabase.open({
      serverUrl: databaseUrl ?? '',
      name: 'dash_test_same_workspace_links',
    });
    for (const table of [
      'task',
      'research_thread',
      'agent_profile',
      'service_profile',
      '"user"',
      'workspace',
    ]) {
      await database.system.execute(`delete from ${table}`);
    }
    await TwoWorkspaces.store(database);
    return database;
  }
}

describe.skipIf(databaseUrl === null)(
  'a write naming another workspace’s row',
  () => {
    let database: PostgresDatabase;

    beforeAll(async () => {
      database = await LinkedDatabase.open();
    });

    afterAll(async () => {
      await database.close();
    });

    it('is refused for a task’s bench', async () => {
      const insert = database.inWorkspace(own.workspace, (tx) =>
        tx.insert(taskTable).values({ ...task, serviceProfileId: other.bench }),
      );

      await expect(insert).rejects.toMatchObject(
        Refusal.saying('task_service_profile_id_workspace_fk'),
      );
    });

    it('is refused for an agent profile’s bench', async () => {
      const insert = database.inWorkspace(own.workspace, (tx) =>
        tx
          .insert(agentProfileBenchTable)
          .values({ agentProfileId: own.agentProfile, benchId: other.bench }),
      );

      await expect(insert).rejects.toMatchObject(
        Refusal.saying('new row violates row-level security policy'),
      );
    });

    it('is refused for the question an artifact is attached to', async () => {
      const insert = database.inWorkspace(own.workspace, (tx) =>
        tx
          .insert(artifactQuestionTable)
          .values({ artifactId: own.artifact, questionId: other.question }),
      );

      await expect(insert).rejects.toMatchObject(
        Refusal.saying('new row violates row-level security policy'),
      );
    });

    it('is refused for the item that asks a question', async () => {
      const move = database.inWorkspace(own.workspace, (tx) =>
        tx
          .update(agentQuestionTable)
          .set({ needsYouItemId: other.item })
          .where(eq(agentQuestionTable.id, own.question)),
      );

      await expect(move).rejects.toMatchObject(
        Refusal.saying('new row violates row-level security policy'),
      );
    });
  },
);

describe.skipIf(databaseUrl === null)('links within a workspace', () => {
  let database: PostgresDatabase;

  beforeAll(async () => {
    database = await LinkedDatabase.open();
  });

  afterAll(async () => {
    await database.close();
  });

  it('are accepted', async () => {
    await database.inWorkspace(own.workspace, async (tx) => {
      await tx.insert(taskTable).values({
        ...task,
        serviceProfileId: own.bench,
        agentProfileId: own.agentProfile,
        parentTaskId: own.task,
      });
      await tx
        .insert(agentProfileBenchTable)
        .values({ agentProfileId: own.agentProfile, benchId: own.bench });
      await tx
        .insert(artifactQuestionTable)
        .values({ artifactId: own.artifact, questionId: own.question });
      await tx
        .update(agentQuestionTable)
        .set({ needsYouItemId: own.item })
        .where(eq(agentQuestionTable.id, own.question));
    });

    const seen = await database.inWorkspace(own.workspace, (tx) =>
      tx
        .select({ item: agentQuestionTable.needsYouItemId })
        .from(agentQuestionTable),
    );
    expect(seen).toEqual([{ item: own.item }]);
  });

  it('are emptied alone when what they name is deleted, leaving the workspace', async () => {
    const unnamed = await database.system.execute(
      `select conname from pg_constraint where contype = 'f' and confdeltype = 'n' and cardinality(conkey) > 1 and coalesce(cardinality(confdelsetcols), 0) <> 1`,
    );

    expect(unnamed.rows).toEqual([]);
  });
});
