import pg from 'pg';

import { MigratedTestDatabase } from '#src/platform/__tests__/support/migrated-test-database.ts';
import type { PostgresDatabase } from '#src/platform/services/database/database.ts';

/** An empty, migrated database of a test file's own, with no workflows left from an earlier run. */
export class JiraAppDatabase {
  static async create(props: {
    serverUrl: string;
    name: string;
  }): Promise<{ database: PostgresDatabase; url: string }> {
    const server = new pg.Client({ connectionString: props.serverUrl });
    await server.connect();
    try {
      await server.query(
        `drop database if exists "${props.name}" with (force)`,
      );
    } finally {
      await server.end();
    }

    const url = new URL(props.serverUrl);
    url.pathname = `/${props.name}`;
    return {
      database: await MigratedTestDatabase.open(props),
      url: url.toString(),
    };
  }
}
