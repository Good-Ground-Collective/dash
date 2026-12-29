import { SeededFoundingWorkspace } from '#src/workspaces/__tests__/support/seeded-founding-workspace.ts';
import pg from 'pg';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import {
  adaId,
  graceId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { MigrationsFolder } from '#src/platform/__tests__/support/migrations-folder.ts';
import { PostgresDatabase } from '#src/platform/services/database/database.ts';
import { DrizzleSummarySettingsRepository } from '#src/summaries/repositories/summary-settings/summary-settings-repository.ts';
import { userSummarySettingTable } from '#src/summaries/repositories/summary-settings/summary-settings-table.ts';
import { DrizzleSummarySpendRepository } from '#src/summaries/repositories/summary-spend/summary-spend-repository.ts';
import { agentSummarySpendTable } from '#src/summaries/repositories/summary-spend/summary-spend-table.ts';

/**
 * A migrated database of its own on the test Postgres, so test files running side by side
 * never reset each other's rows. It holds the founding
 * workspace, Ada and Grace, with no settings or spend, after each reset.
 */
export class SummariesDatabase {
  readonly database: PostgresDatabase;
  readonly settings: DrizzleSummarySettingsRepository;
  readonly spend: DrizzleSummarySpendRepository;

  private constructor(props: { url: string }) {
    this.database = new PostgresDatabase({
      url: props.url,
      queryTimeoutMilliseconds: 0,
    });
    this.settings = new DrizzleSummarySettingsRepository({
      database: this.database,
    });
    this.spend = new DrizzleSummarySpendRepository({
      database: this.database,
    });
  }

  async reset(): Promise<void> {
    const system = this.database.system;
    await system.delete(userSummarySettingTable);
    await system.delete(agentSummarySpendTable);
    await system.delete(userTable);
    await SeededFoundingWorkspace.in(this.database);
    await system.insert(userTable).values([
      {
        id: adaId,
        name: 'Ada',
        email: 'ada@example.com',
        createdAt: new Date('2026-01-01T00:00:00Z'),
      },
      {
        id: graceId,
        name: 'Grace',
        email: 'grace@example.com',
        createdAt: new Date('2026-02-01T00:00:00Z'),
      },
    ]);
  }

  async close(): Promise<void> {
    await this.database.close();
  }

  /** The test database once the suite has opened it. */
  static required(store: SummariesDatabase | undefined): SummariesDatabase {
    if (store === undefined) {
      throw new TypeError('Set DASH_TEST_DATABASE_URL to run repository tests');
    }
    return store;
  }

  /** Creates `name` on the server at `serverUrl` when it is missing, and migrates it. */
  static async open(props: {
    serverUrl: string;
    name: string;
  }): Promise<SummariesDatabase> {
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
    const opened = new SummariesDatabase({ url: url.toString() });
    await opened.database.migrate({
      migrationsFolder: MigrationsFolder.path(),
    });
    return opened;
  }
}
