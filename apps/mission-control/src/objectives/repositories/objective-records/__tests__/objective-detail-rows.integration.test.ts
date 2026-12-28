import { sql } from 'drizzle-orm';
import { describe, expect, inject, it } from 'vitest';

import { SeededConnection } from '#src/connections/__tests__/support/workspaces/seeded-connection.ts';
import {
  adaId,
  fixedNow,
  ObjectivesFixtures,
  ownedId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { DrizzleObjectiveRecordWriter } from '#src/objectives/repositories/objective-records/objective-record-writer.ts';
import { TrackerRecords } from '#src/objectives/services/tracker-records/tracker-records.ts';
import { DatabaseBeforeMigration } from '#src/platform/__tests__/support/database-before-migration.ts';
import { MigrationsFolder } from '#src/platform/__tests__/support/migrations-folder.ts';
import type { PostgresDatabase } from '#src/platform/services/database/database.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');

/** Writes `E1`'s detail and `T2` the way the version without the sandbox columns does. */
class PreviousVersion {
  static async seed(database: PostgresDatabase): Promise<void> {
    await database.system.execute(
      sql`insert into "user" (id, name, email) values (${adaId}, 'Ada', 'ada@example.com')`,
    );
    await SeededConnection.in(database, {
      id: ownedId,
      provider: 'github',
      kind: 'owned',
      installationId: '42',
      accountExternalId: '9919',
      accountLogin: 'acme',
      accountKind: 'organization',
      accountUrl: 'https://github.com/acme',
      settingsUrl: 'https://github.com/settings/installations/42',
      repositorySelection: 'selected',
      connectedBy: adaId,
    });
  }

  static async write(database: PostgresDatabase, title: string): Promise<void> {
    await database.system.execute(sql`
      insert into objective_ticket
        (connection_id, node_id, title, url, state, status_name, stage,
         last_activity_at, synced_at, epic_node_id, position)
      values
        (${ownedId}, 'T2', ${title}, 'https://github.com/acme/app/issues/2',
         'open', 'To do', 'todo', now(), ${fixedNow.toISOString()}, 'E1', 1)
      on conflict (connection_id, node_id)
      do update set title = excluded.title`);
    await database.system.execute(sql`
      insert into objective_detail
        (connection_id, node_id, level, description, synced_at)
      values
        (${ownedId}, 'E1', 'epic', ${title}, ${fixedNow.toISOString()})
      on conflict (connection_id, node_id)
      do update set description = excluded.description`);
  }
}

class Stored {
  static async marks(database: PostgresDatabase) {
    const { rows } = await database.system.execute(sql`
      select title as "written", sandbox from objective_ticket
        where node_id = 'T2'
      union all
      select description, sandbox from objective_detail where node_id = 'E1'`);
    return rows;
  }

  static async nextRead(database: PostgresDatabase): Promise<void> {
    const snapshot = ObjectivesFixtures.snapshot();
    await new DrizzleObjectiveRecordWriter({ database }).replace({
      workspaceId: foundingWorkspaceId,
      connectionId: ownedId,
      records: TrackerRecords.from({
        ...snapshot,
        epics: snapshot.epics.map((epic) => ({
          ...epic,
          description: 'Read',
          sandbox: 'container',
        })),
        tickets: snapshot.tickets.map((ticket) => ({
          ...ticket,
          sandbox: 'host',
        })),
      }),
      truncated: false,
      droppedKeys: [],
      syncedAt: new Date(fixedNow.getTime() + 60_000),
    });
  }
}

describe.skipIf(databaseUrl === null)('0143_objective_sandbox_marks', () => {
  it('leaves earlier rows unmarked, takes the previous version’s writes, refuses other words and lets the next read mark them', async () => {
    const database = await DatabaseBeforeMigration.create({
      serverUrl: databaseUrl ?? '',
      name: 'dash_test_before_objective_sandbox_marks',
      migration: 'objective_sandbox_marks',
    });
    try {
      await PreviousVersion.seed(database);
      await PreviousVersion.write(database, 'Before');

      await database.migrate({ migrationsFolder: MigrationsFolder.path() });

      await expect(Stored.marks(database)).resolves.toEqual([
        { written: 'Before', sandbox: null },
        { written: 'Before', sandbox: null },
      ]);
      await PreviousVersion.write(database, 'Upserted');
      for (const table of ['objective_ticket', 'objective_detail']) {
        await expect(
          database.system.execute(
            sql`update ${sql.identifier(table)} set sandbox = 'Host'`,
          ),
        ).rejects.toMatchObject({
          cause: { constraint: `${table}_sandbox_check` },
        });
      }

      await Stored.nextRead(database);
      await PreviousVersion.write(database, 'Older version again');

      await expect(Stored.marks(database)).resolves.toEqual([
        { written: 'Older version again', sandbox: 'host' },
        { written: 'Older version again', sandbox: 'container' },
      ]);
    } finally {
      await database.close();
    }
  }, 120_000);
});
