import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';
import type { RequestScopedOwner } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-owners.ts';

/**
 * One request-scoped table, seeded with one row for each owner. A row is known by its key, a
 * column that tells the two owners' rows apart.
 */
export interface RequestScopedFixture {
  /** The key of the owner's row. */
  key(owner: RequestScopedOwner): string;
  /** Writes the owner's row and whatever it hangs from, as the tables' owner. */
  seed(executor: DatabaseExecutor, owner: RequestScopedOwner): Promise<void>;
  /** The key of every row the executor sees, sorted. */
  seen(executor: DatabaseExecutor): Promise<string[]>;
  /** Changes the rows with this key and returns those it changed. */
  rewrite(executor: DatabaseExecutor, key: string): Promise<object[]>;
}
