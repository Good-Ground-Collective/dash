import pg from 'pg';

import { MigrationsFolder } from '#src/platform/__tests__/support/migrations-folder.ts';
import { PostgresDatabase } from '#src/platform/services/database/database.ts';

/** A test database of its own on a Postgres server, created when missing and migrated. */
export class MigratedTestDatabase {
  /** Migrates `name` on the server at `serverUrl`, creating it when it is missing. */
  static async open(props: {
    serverUrl: string;
    name: string;
  }): Promise<PostgresDatabase> {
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
    const database = new PostgresDatabase({
      url: url.toString(),
      queryTimeoutMilliseconds: 0,
    });
    await database.migrate({
      migrationsFolder: MigrationsFolder.path(),
    });
    return database;
  }
}
