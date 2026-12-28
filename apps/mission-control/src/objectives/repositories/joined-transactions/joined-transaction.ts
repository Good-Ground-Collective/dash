import type {
  Database,
  Transaction,
} from '#src/platform/services/database/database.ts';

interface Joining<T> {
  database: Database;
  workspaceId: string;
  transaction?: Transaction | undefined;
  work: (transaction: Transaction) => Promise<T>;
}

/**
 * The transaction a repository method that a caller may already hold one for runs in: the
 * caller's, or else one of its own that sees only the workspace's rows. A transaction passed in
 * must already come from `inWorkspace` for the same `workspaceId`, because it is not checked
 * against it.
 */
export class JoinedTransaction {
  static run<T>(props: Joining<T>): Promise<T> {
    return props.transaction === undefined
      ? props.database.inWorkspace(props.workspaceId, props.work)
      : props.work(props.transaction);
  }

  /** As `run`, but a failure in `work` leaves the caller's transaction usable. */
  static isolated<T>(props: Joining<T>): Promise<T> {
    return props.transaction === undefined
      ? props.database.inWorkspace(props.workspaceId, props.work)
      : props.transaction.transaction(props.work);
  }
}
