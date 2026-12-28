import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import pg from 'pg';
import { z } from 'zod';

import { MigrationsFolder } from '#src/platform/__tests__/support/migrations-folder.ts';
import { PostgresDatabase } from '#src/platform/services/database/database.ts';

const journalSchema = z.looseObject({
  entries: z.array(z.looseObject({ idx: z.number(), tag: z.string() })),
});

/** A new database holding a deployment as it was before one migration ran, so a test can store rows the old way and then upgrade it. */
export class DatabaseBeforeMigration {
  /** Creates the database `name`, replacing any earlier one, and runs every migration before `migration`, named by its tag without the number. */
  static async create(props: {
    serverUrl: string;
    name: string;
    migration: string;
  }): Promise<PostgresDatabase> {
    const server = new pg.Client({ connectionString: props.serverUrl });
    await server.connect();
    await server.query(`drop database if exists "${props.name}" with (force)`);
    await server.query(`create database "${props.name}"`);
    await server.end();

    const url = new URL(props.serverUrl);
    url.pathname = `/${props.name}`;
    const database = new PostgresDatabase({
      url: url.toString(),
      queryTimeoutMilliseconds: 0,
    });

    await DatabaseBeforeMigration.upgrade(database, props.migration);

    return database;
  }

  /**
   * Runs every migration `database` has not run yet that comes before `migration`, named by its tag
   * without the number.
   */
  static async upgrade(
    database: PostgresDatabase,
    migration: string,
  ): Promise<void> {
    const folder = await mkdtemp(join(tmpdir(), 'dash-migrations-'));
    await cp(MigrationsFolder.path(), folder, { recursive: true });
    const journalPath = join(folder, 'meta', '_journal.json');
    const journal = journalSchema.parse(
      JSON.parse(await readFile(journalPath, 'utf8')),
    );
    const { idx: first } = z
      .object({ idx: z.number() })
      .parse(journal.entries.find(({ tag }) => tag.endsWith(`_${migration}`)));
    await writeFile(
      journalPath,
      JSON.stringify({
        ...journal,
        entries: journal.entries.filter(({ idx }) => idx < first),
      }),
    );
    await database.migrate({ migrationsFolder: folder });
    await rm(folder, { recursive: true });
  }
}
