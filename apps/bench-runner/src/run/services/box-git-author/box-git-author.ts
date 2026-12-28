import type { StartBoxed } from '#src/protocol/contracts/boxed/start-boxed.schema.ts';

export type StartGitAuthor = NonNullable<StartBoxed['gitAuthor']>;

/** Who a boxed run's commits are by, where nothing in the container says. */
export interface BoxGitAuthor {
  /**
   * Sets each given value in the container's global git config, unless git has one already at
   * system or global scope. A repository's own config still wins. Never rejects: a run whose author
   * cannot be set starts all the same.
   */
  apply(author: StartGitAuthor): Promise<void>;
}
