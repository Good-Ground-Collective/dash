import { drizzle } from 'drizzle-orm/node-postgres';

import type {
  Database,
  Transaction,
} from '#src/platform/services/database/database.ts';

/** A database that has never been connected to: the modules only keep it until a request reaches a repository. */
export class UnconnectedDatabase implements Database {
  readonly name = 'database';
  readonly orm = drizzle.mock();
  readonly system = this.orm;

  inWorkspace<T>(
    _workspaceId: string,
    fn: (tx: Transaction) => Promise<T>,
  ): Promise<T> {
    return this.orm.transaction(fn);
  }

  async check(): Promise<void> {}

  async close(): Promise<void> {}

  async migrate(): Promise<void> {}
}
