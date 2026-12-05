import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';

/** A question Dash cancelled when its session ended or was lost, and the Needs you item that asked it. */
export interface CancelledSessionQuestion {
  questionId: string;
  sessionId: string;
  needsYouItemId: string | null;
}

/** The questions an agent asked through its mailbox, as far as the end of a session reaches them. */
export interface SessionQuestions {
  /** Cancels every open question of the principal's session on `transaction`, so it commits with the item resolution that ends the session's waiting, and answers the ones it cancelled. */
  cancel(props: {
    principalId: string;
    sessionId: string;
    transaction: DatabaseExecutor | null;
  }): Promise<CancelledSessionQuestion[]>;
  /** Tells the owner each cancelled question closed, once the cancel has committed. */
  announce(props: {
    ownerUserId: string;
    cancelled: CancelledSessionQuestion[];
  }): void;
}
