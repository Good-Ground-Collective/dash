import { sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { z } from 'zod';

import type { HealthProbe } from '#src/platform/contracts/health-probe.ts';
import { postgresUrlSchema } from '#src/platform/definitions/config/app-config.ts';

export const databasePropsSchema = z.object({
  url: postgresUrlSchema,
  queryTimeoutMilliseconds: z
    .number()
    .int()
    .nonnegative()
    .default(5000)
    .describe(
      'Client-side bound on each query, so a stalled health probe releases its connection. 0 disables it, as migrations do.',
    ),
});

/** What a query runs on: the database itself, or the transaction a caller opened on it. */
export type DatabaseExecutor = Pick<
  NodePgDatabase,
  'select' | 'insert' | 'update' | 'delete'
>;

/** An open database transaction, for work that has to stand or fall with its caller's. */
export type Transaction = Parameters<
  Parameters<Database['orm']['transaction']>[0]
>[0];

export interface Database extends HealthProbe {
  readonly orm: NodePgDatabase;
  /** The same executor as `orm`, as the tables' owner, which row-level security does not limit. */
  readonly system: NodePgDatabase;
  /**
   * Runs `fn` in one transaction that row-level security limits to the workspace's rows.
   * Everything inside `fn` must use `tx`: a query on `orm` or `system` there takes another pooled
   * connection as the owner, silently bypasses row-level security, and can deadlock on the row
   * locks the open transaction holds.
   */
  inWorkspace<T>(
    workspaceId: string,
    fn: (tx: Transaction) => Promise<T>,
  ): Promise<T>;
  close(): Promise<void>;
  migrate(props: { migrationsFolder: string }): Promise<void>;
}

export class PostgresDatabase implements Database {
  readonly name = 'database';
  readonly orm: NodePgDatabase;
  readonly system: NodePgDatabase;
  private readonly pool: pg.Pool;

  constructor(props: z.input<typeof databasePropsSchema>) {
    const { url, queryTimeoutMilliseconds } = databasePropsSchema.parse(props);
    this.pool = new pg.Pool({
      connectionString: url,
      connectionTimeoutMillis: 5000,
      query_timeout: queryTimeoutMilliseconds,
    });
    this.orm = drizzle({ client: this.pool });
    this.system = this.orm;
  }

  inWorkspace<T>(
    workspaceId: string,
    fn: (tx: Transaction) => Promise<T>,
  ): Promise<T> {
    return this.orm.transaction(async (tx) => {
      await tx.execute(sql`set local role mission_control_app`);
      await tx.execute(
        sql`select set_config('app.workspace_id', ${workspaceId}, true)`,
      );
      return fn(tx);
    });
  }

  async check(): Promise<void> {
    await this.pool.query('select 1');
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  async migrate(props: { migrationsFolder: string }): Promise<void> {
    await migrate(this.system, { migrationsFolder: props.migrationsFolder });
  }
}
