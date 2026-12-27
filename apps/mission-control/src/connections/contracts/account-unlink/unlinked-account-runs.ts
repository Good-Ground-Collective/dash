import type { Transaction } from '#src/platform/services/database/database.ts';

/** Stops the runs that reach a provider as a person who unlinks their account. */
export interface UnlinkedAccountRuns {
  /**
   * Marks the person's held tasks with no agent, within `transaction` when given. With
   * `claimedBy`, only those claimed up to then. Answers what tells listeners of it, to call once
   * the unlink is committed.
   */
  revokeGithubLink(props: {
    userId: string;
    transaction?: Transaction;
    claimedBy?: Date;
  }): Promise<() => Promise<void>>;
}
