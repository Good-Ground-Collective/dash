import type {
  CancelledSessionQuestion,
  SessionQuestions,
} from '#src/agents/services/session-questions/session-questions.ts';
import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';

/** Session questions that cancel what a test has put in `open`, and keep what was cancelled and announced. */
export class RecordedSessionQuestions implements SessionQuestions {
  /** The questions that are open, by `principalId/sessionId`. */
  readonly open = new Map<string, CancelledSessionQuestion[]>();
  readonly cancelCalls: {
    principalId: string;
    sessionId: string;
    transaction: DatabaseExecutor | null;
  }[] = [];
  readonly announced: {
    ownerUserId: string;
    cancelled: CancelledSessionQuestion[];
  }[] = [];

  async cancel(props: {
    principalId: string;
    sessionId: string;
    transaction: DatabaseExecutor | null;
  }): Promise<CancelledSessionQuestion[]> {
    this.cancelCalls.push(props);
    const key = `${props.principalId}/${props.sessionId}`;
    const cancelled = this.open.get(key) ?? [];
    this.open.delete(key);
    return cancelled;
  }

  announce(props: {
    ownerUserId: string;
    cancelled: CancelledSessionQuestion[];
  }): void {
    this.announced.push(props);
  }
}
