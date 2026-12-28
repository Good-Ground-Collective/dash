import { SeededFoundingWorkspace } from '#src/workspaces/__tests__/support/seeded-founding-workspace.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { eq, inArray } from 'drizzle-orm';
import pg from 'pg';
import { z } from 'zod';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import { DrizzleBenchConfigRepository } from '#src/benches/repositories/bench-configs/bench-config-repository.ts';
import { benchConfigTable } from '#src/benches/repositories/bench-configs/bench-configs-table.ts';
import { MigrationsFolder } from '#src/platform/__tests__/support/migrations-folder.ts';
import { PostgresDatabase } from '#src/platform/services/database/database.ts';

const benchConfigsDatabasePropsSchema = z.object({ url: z.url() });

/** The bench accounts that have configs in these tests, and the person who owns them. */
export const benchAccountIds = {
  owner: '00000000-0000-4000-8000-0000000000a0',
  studioMac: '00000000-0000-4000-8000-0000000000a1',
  otherMac: '00000000-0000-4000-8000-0000000000a2',
} as const;

/**
 * A migrated database of its own on the test Postgres. After each reset it holds an owner and two bench accounts, and no bench configs.
 */
export class BenchConfigsDatabase {
  readonly database: PostgresDatabase;
  readonly configs: DrizzleBenchConfigRepository;

  private constructor(props: z.input<typeof benchConfigsDatabasePropsSchema>) {
    const parsed = benchConfigsDatabasePropsSchema.parse(props);
    this.database = new PostgresDatabase({
      url: parsed.url,
      queryTimeoutMilliseconds: 0,
    });
    this.configs = new DrizzleBenchConfigRepository({
      database: this.database,
    });
  }

  async reset(): Promise<void> {
    const system = this.database.system;
    await system
      .delete(userTable)
      .where(
        inArray(userTable.id, [
          benchAccountIds.studioMac,
          benchAccountIds.otherMac,
        ]),
      );
    await system
      .delete(userTable)
      .where(eq(userTable.id, benchAccountIds.owner));
    await system.insert(userTable).values([
      { id: benchAccountIds.owner, name: 'Ada', email: 'ada@example.com' },
      {
        id: benchAccountIds.studioMac,
        name: 'Studio Mac',
        email: 'studio-mac@example.com',
        kind: 'service',
      },
      {
        id: benchAccountIds.otherMac,
        name: 'Other Mac',
        email: 'other-mac@example.com',
        kind: 'service',
      },
    ]);
    await SeededFoundingWorkspace.in(this.database);
    await system.insert(serviceProfileTable).values([
      {
        principalId: benchAccountIds.studioMac,
        ownerUserId: benchAccountIds.owner,
        workspaceId: foundingWorkspaceId,
        benchId: 'studio-mac',
        description: 'The desk machine',
      },
      {
        principalId: benchAccountIds.otherMac,
        ownerUserId: benchAccountIds.owner,
        workspaceId: foundingWorkspaceId,
        benchId: 'other-mac',
        description: 'Another desk',
      },
    ]);
  }

  /** The `bench_config` rows that exist, by bench account. */
  async storedIds(): Promise<string[]> {
    const rows = await this.database.system
      .select({ id: benchConfigTable.principalId })
      .from(benchConfigTable);
    return rows.map((row) => row.id);
  }

  async close(): Promise<void> {
    await this.database.close();
  }

  /** The test database once the suite has opened it. */
  static required(
    store: BenchConfigsDatabase | undefined,
  ): BenchConfigsDatabase {
    if (store === undefined) {
      throw new TypeError('Set DASH_TEST_DATABASE_URL to run repository tests');
    }
    return store;
  }

  /** Creates `name` on the server at `serverUrl` when it is missing, and migrates it. */
  static async open(props: {
    serverUrl: string;
    name: string;
  }): Promise<BenchConfigsDatabase> {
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
    const opened = new BenchConfigsDatabase({ url: url.toString() });
    await opened.database.migrate({
      migrationsFolder: MigrationsFolder.path(),
    });
    return opened;
  }
}
