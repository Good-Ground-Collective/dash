import { SeededFoundingWorkspace } from '#src/workspaces/__tests__/support/seeded-founding-workspace.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import pg from 'pg';
import { z } from 'zod';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import { noteIds } from '#src/memory/__tests__/support/mission-note-fixtures.ts';
import { DrizzleMissionNoteMarkRepository } from '#src/memory/repositories/mission-note-marks/mission-note-mark-repository.ts';
import { DrizzleMissionNoteRepository } from '#src/memory/repositories/mission-notes/mission-note-repository.ts';
import { missionNoteTable } from '#src/memory/repositories/mission-notes/mission-notes-table.ts';
import { MigrationsFolder } from '#src/platform/__tests__/support/migrations-folder.ts';
import { PostgresDatabase } from '#src/platform/services/database/database.ts';

const missionNotesDatabasePropsSchema = z.object({ url: z.url() });

/**
 * A migrated database of its own on the test Postgres, so test files running side by side never
 * reset each other's rows. After each reset it holds Ada with the desk bench, Grace with hers,
 * and no notes.
 */
export class MissionNotesDatabase {
  readonly database: PostgresDatabase;
  readonly notes: DrizzleMissionNoteRepository;
  readonly marks: DrizzleMissionNoteMarkRepository;

  private constructor(props: z.input<typeof missionNotesDatabasePropsSchema>) {
    const parsed = missionNotesDatabasePropsSchema.parse(props);
    this.database = new PostgresDatabase({
      url: parsed.url,
      queryTimeoutMilliseconds: 0,
    });
    this.notes = new DrizzleMissionNoteRepository({ database: this.database });
    this.marks = new DrizzleMissionNoteMarkRepository({
      database: this.database,
    });
  }

  async reset(): Promise<void> {
    const orm = this.database.orm;
    await orm.delete(missionNoteTable);
    await orm.delete(serviceProfileTable);
    await orm.delete(userTable);
    await orm.insert(userTable).values([
      { id: noteIds.ada, name: 'Ada', email: 'ada@example.com' },
      { id: noteIds.grace, name: 'Grace', email: 'grace@example.com' },
      {
        id: noteIds.deskBench,
        name: 'Desk bench',
        email: 'desk-bench@example.com',
      },
      {
        id: noteIds.graceBench,
        name: 'Grace bench',
        email: 'grace-bench@example.com',
      },
    ]);
    await SeededFoundingWorkspace.in(this.database);
    await orm.insert(serviceProfileTable).values([
      {
        principalId: noteIds.deskBench,
        ownerUserId: noteIds.ada,
        workspaceId: foundingWorkspaceId,
        benchId: 'desk-bench',
        description: 'The desk machine',
      },
      {
        principalId: noteIds.graceBench,
        ownerUserId: noteIds.grace,
        workspaceId: foundingWorkspaceId,
        benchId: 'grace-bench',
        description: 'Grace’s desk',
      },
    ]);
  }

  async close(): Promise<void> {
    await this.database.close();
  }

  /** The test database once the suite has opened it. */
  static required(
    store: MissionNotesDatabase | undefined,
  ): MissionNotesDatabase {
    if (store === undefined) {
      throw new TypeError('Set DASH_TEST_DATABASE_URL to run repository tests');
    }
    return store;
  }

  /** Creates `name` on the server at `serverUrl` when it is missing, and migrates it. */
  static async open(props: {
    serverUrl: string;
    name: string;
  }): Promise<MissionNotesDatabase> {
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
    const opened = new MissionNotesDatabase({ url: url.toString() });
    await opened.database.migrate({
      migrationsFolder: MigrationsFolder.path(),
    });
    return opened;
  }
}
