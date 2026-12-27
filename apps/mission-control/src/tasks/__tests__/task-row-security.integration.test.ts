import { asc, eq, sql } from 'drizzle-orm';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TasksDatabase } from '#src/tasks/__tests__/support/tasks-database.ts';
import { researchThreadTable } from '#src/tasks/repositories/research-threads/research-threads-table.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
const otherWorkspaceId = taskIds.otherWorkspace;
const threadIds = new Map<string, string>([
  [foundingWorkspaceId, '00000000-0000-4000-8000-0000000000a1'],
  [otherWorkspaceId, '00000000-0000-4000-8000-0000000000a2'],
]);
let store: TasksDatabase | undefined;

class SeededTasks {
  static database() {
    if (store === undefined) {
      throw new Error('got no test database, wanted one opened in beforeAll');
    }
    return store.database;
  }

  static row(workspaceId: string, question: string) {
    return {
      workspaceId,
      threadId: threadIds.get(workspaceId) ?? '',
      origin: 'new' as const,
      ownerUserId: taskIds.ada,
      benchName: 'Desk bench',
      kind: 'research',
      question,
    };
  }

  static async seed(): Promise<void> {
    const system = SeededTasks.database().system;
    await system.insert(researchThreadTable).values(
      [...threadIds].map(([workspaceId, id]) => ({
        id,
        workspaceId,
        ownerUserId: taskIds.ada,
        title: 'Which queue suits a long run?',
      })),
    );
    await system
      .insert(taskTable)
      .values([
        SeededTasks.row(foundingWorkspaceId, 'founding question'),
        SeededTasks.row(otherWorkspaceId, 'other question'),
      ]);
  }

  /** Every task's question as the owner sees it. */
  static async questions(): Promise<string[]> {
    const rows = await SeededTasks.database()
      .system.select({ question: taskTable.question })
      .from(taskTable)
      .orderBy(asc(taskTable.question));
    return rows.map((row) => row.question);
  }
}

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await TasksDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_task_row_security',
    });
  }
});

beforeEach(async () => {
  if (store !== undefined) {
    await store.reset();
    await SeededTasks.seed();
  }
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)('task row-level security', () => {
  it('runs a workspace’s work as a role that row-level security applies to', async () => {
    const role = await SeededTasks.database().inWorkspace(
      foundingWorkspaceId,
      (tx) =>
        tx.execute(
          sql`select current_user as name, rolsuper, rolbypassrls from pg_roles where rolname = current_user`,
        ),
    );

    expect(role.rows).toEqual([
      { name: 'mission_control_app', rolsuper: false, rolbypassrls: false },
    ]);
  });

  it('shows only the workspace’s tasks to a query with no filter', async () => {
    const seen = await SeededTasks.database().inWorkspace(
      foundingWorkspaceId,
      (tx) => tx.select().from(taskTable),
    );

    expect(seen.map((task) => task.question)).toEqual(['founding question']);
  });

  it('changes no task of another workspace', async () => {
    const changed = await SeededTasks.database().inWorkspace(
      foundingWorkspaceId,
      (tx) =>
        tx
          .update(taskTable)
          .set({ question: 'rewritten' })
          .where(eq(taskTable.workspaceId, otherWorkspaceId))
          .returning(),
    );

    expect(changed).toEqual([]);
    expect(await SeededTasks.questions()).toEqual([
      'founding question',
      'other question',
    ]);
  });

  it('refuses a task that carries another workspace’s id', async () => {
    const insert = SeededTasks.database().inWorkspace(
      foundingWorkspaceId,
      (tx) =>
        tx
          .insert(taskTable)
          .values(SeededTasks.row(otherWorkspaceId, 'planted question')),
    );

    await expect(insert).rejects.toMatchObject({
      cause: {
        message: expect.stringContaining(
          'new row violates row-level security policy',
        ),
      },
    });
  });
});

describe.skipIf(databaseUrl === null)(
  'task rows outside a workspace’s work',
  () => {
    it('shows every task to a query outside a workspace', async () => {
      expect(await SeededTasks.questions()).toEqual([
        'founding question',
        'other question',
      ]);
    });

    it('shows the restricted role no task when its transaction names no workspace', async () => {
      const database = SeededTasks.database();
      await database.inWorkspace(foundingWorkspaceId, (tx) =>
        tx.select().from(taskTable),
      );

      const seen = await database.system.transaction(async (tx) => {
        await tx.execute(sql`set local role mission_control_app`);
        return tx.select().from(taskTable);
      });

      expect(seen).toEqual([]);
    });

    it('forces row-level security on no table', async () => {
      const forced = await SeededTasks.database().system.execute(
        sql`select relname from pg_class where relforcerowsecurity`,
      );

      expect(forced.rows).toEqual([]);
    });
  },
);
