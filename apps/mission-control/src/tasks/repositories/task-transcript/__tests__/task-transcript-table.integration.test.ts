import { afterEach, describe, expect, inject, it } from 'vitest';

import { DatabaseBeforeMigration } from '#src/platform/__tests__/support/database-before-migration.ts';
import { MigrationsFolder } from '#src/platform/__tests__/support/migrations-folder.ts';
import type { PostgresDatabase } from '#src/platform/services/database/database.ts';
import { SeededRows } from '#src/workspaces/__tests__/support/memberships/seeded/seeded-rows.ts';

const databaseUrl = inject('databaseUrl');

const person = 'f0000000-0000-4000-8000-0000000000a1';
const sides = (['a', 'b'] as const).map(
  (tag) => new SeededRows({ tag, ownerId: person, memberId: person }),
);

let database: PostgresDatabase | undefined;
afterEach(async () => {
  await database?.close();
});

/** Two workspaces with a task and a line each, stored before lines had a workspace of their own. */
class StoredLines {
  static statements(): string[] {
    return sides.flatMap((rows) => [
      rows.insert('workspace', { id: rows.workspaceId, name: rows.tag }),
      rows.insert('research_thread', {
        id: rows.id(31),
        ownerUserId: person,
        title: 'Why?',
        workspaceId: rows.workspaceId,
      }),
      rows.insert('task', {
        id: rows.id(32),
        threadId: rows.id(31),
        workspaceId: rows.workspaceId,
        origin: 'new',
        ownerUserId: person,
        benchName: 'studio',
        kind: 'chat',
        question: 'Why?',
      }),
      rows.insert('task_transcript_entry', {
        taskId: rows.id(32),
        seq: 1,
        role: 'owner',
        text: 'Hi',
      }),
    ]);
  }
}

describe.skipIf(databaseUrl === null)(
  'upgrading stored transcript lines into workspaces',
  () => {
    it("gives each line its task's workspace", async () => {
      database = await DatabaseBeforeMigration.create({
        serverUrl: databaseUrl ?? '',
        name: 'dash_test_transcript_workspaces',
        migration: 'transcript_sample_workspaces',
      });
      for (const statement of [
        `insert into "user" (id, name, email, kind) values ('${person}', 'Ada', 'ada@example.com', 'user')`,
        ...StoredLines.statements(),
      ]) {
        await database.system.execute(statement);
      }

      await database.migrate({ migrationsFolder: MigrationsFolder.path() });

      const lines = await database.system.execute(
        `select task_id as "taskId", workspace_id as "workspaceId" from task_transcript_entry order by task_id`,
      );
      expect(lines.rows).toEqual(
        sides.map((rows) => ({
          taskId: rows.id(32),
          workspaceId: rows.workspaceId,
        })),
      );
    });
  },
);
