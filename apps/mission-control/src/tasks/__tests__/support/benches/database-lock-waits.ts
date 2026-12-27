import pg from 'pg';
import { vi } from 'vitest';
import { z } from 'zod';

const databaseLockWaitsPropsSchema = z.object({
  client: z.custom<pg.Client>(),
  pid: z.int(),
});

const pidRowsSchema = z.array(z.object({ pid: z.int() }));

/**
 * A connection of its own to a test database, which holds locks for a test and sees which other
 * connection is waiting on whom.
 */
export class DatabaseLockWaits {
  /** This connection's Postgres process id. */
  readonly pid: number;
  private readonly client: pg.Client;

  private constructor(props: z.input<typeof databaseLockWaitsPropsSchema>) {
    const parsed = databaseLockWaitsPropsSchema.parse(props);
    this.client = parsed.client;
    this.pid = parsed.pid;
  }

  async run(statement: string): Promise<void> {
    await this.client.query(statement);
  }

  /**
   * The process id of a connection waiting on `pid`, once there is one. A transaction keeps its
   * first look at the activity view, so each poll drops it.
   */
  async waiterOn(pid: number): Promise<number> {
    return vi.waitFor(async () => {
      await this.client.query('select pg_stat_clear_snapshot()');
      const found = await this.client.query(
        'select pid from pg_stat_activity where datname = current_database() and $1 = any(pg_blocking_pids(pid))',
        [pid],
      );
      const [waiter] = pidRowsSchema.parse(found.rows);
      if (waiter === undefined) {
        throw new TypeError(`Nothing waits on connection ${pid} yet`);
      }
      return waiter.pid;
    }, 4000);
  }

  async close(): Promise<void> {
    await this.client.end();
  }

  static async open(props: {
    serverUrl: string;
    name: string;
  }): Promise<DatabaseLockWaits> {
    const url = new URL(props.serverUrl);
    url.pathname = `/${props.name}`;
    const client = new pg.Client({ connectionString: url.toString() });
    await client.connect();
    const found = await client.query('select pg_backend_pid() as pid');
    const [own] = pidRowsSchema.parse(found.rows);
    return new DatabaseLockWaits({ client, pid: own?.pid ?? 0 });
  }
}
