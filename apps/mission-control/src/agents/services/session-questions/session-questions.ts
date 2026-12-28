import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';

/** A question Dash cancelled when its session ended or was lost, and the Needs you item that asked it. */
export interface CancelledSessionQuestion {
  questionId: string;
  sessionId: string;
  needsYouItemId: string | null;
}

/** The transaction a session's questions are cancelled on, or else the session's workspace. */
export type SessionCancellationScope =
  | { transaction: DatabaseExecutor }
  | { transaction: null; workspaceId: string };

/** The questions an agent asked through its mailbox, as far as the end of a session or the end of its asking reaches them. */
export interface SessionQuestions {
  /**
   * Cancels every open question of the principal's session on `transaction`, so it commits with the
   * item resolution that ends the session's waiting, and answers the ones it cancelled. Questions
   * linked to an item in `sparing` stay open, as their item stays open. A caller with no
   * transaction names the session's `workspaceId`.
   */
  cancel(
    props: {
      principalId: string;
      sessionId: string;
      sparing?: readonly string[] | undefined;
    } & SessionCancellationScope,
  ): Promise<CancelledSessionQuestion[]>;
  /** The ids of the session's open `needs_input` items, subagents' included, that still have an open linked question, taking those item rows `FOR UPDATE` until `transaction` ends. The caller already holds the session's row lock, so a question closing meanwhile either closed first and is seen as closed, or waits and then settles its item itself. */
  askedItemIds(props: {
    principalId: string;
    sessionId: string;
    transaction: DatabaseExecutor;
  }): Promise<string[]>;
  /** Tells the owner each cancelled question closed, once the cancel has committed. */
  announce(props: {
    ownerUserId: string;
    workspaceId: string;
    cancelled: CancelledSessionQuestion[];
  }): void;
}
