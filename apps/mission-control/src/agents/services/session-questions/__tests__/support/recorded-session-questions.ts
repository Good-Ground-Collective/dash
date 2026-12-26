import type {
  CancelledSessionQuestion,
  SessionQuestions,
} from '#src/agents/services/session-questions/session-questions.ts';
import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';

/** Session questions that cancel what a test has put in `open`, and keep what was cancelled and announced. */
export class RecordedSessionQuestions implements SessionQuestions {
  /** The questions that are open, by `principalId/sessionId`. */
  readonly open = new Map<string, CancelledSessionQuestion[]>();
  /** The ids of the items that still have an open question, which `askedItemIds` answers. */
  readonly askedItems = new Set<string>();
  /** How many times `askedItemIds` was read. */
  askedCalls = 0;
  readonly cancelCalls: {
    principalId: string;
    sessionId: string;
    sparing?: readonly string[] | undefined;
    transaction: DatabaseExecutor | null;
  }[] = [];
  readonly announced: {
    ownerUserId: string;
    workspaceId: string;
    cancelled: CancelledSessionQuestion[];
  }[] = [];

  async cancel(props: {
    principalId: string;
    sessionId: string;
    sparing?: readonly string[] | undefined;
    transaction: DatabaseExecutor | null;
  }): Promise<CancelledSessionQuestion[]> {
    this.cancelCalls.push(props);
    const key = `${props.principalId}/${props.sessionId}`;
    const sparing = props.sparing ?? [];
    const questions = this.open.get(key) ?? [];
    const cancelled = questions.filter(
      (question) => !sparing.includes(question.needsYouItemId ?? ''),
    );
    const kept = questions.filter((question) => !cancelled.includes(question));
    if (kept.length === 0) {
      this.open.delete(key);
    } else {
      this.open.set(key, kept);
    }
    return cancelled;
  }

  async askedItemIds(): Promise<string[]> {
    this.askedCalls += 1;
    return [...this.askedItems];
  }

  announce(props: {
    ownerUserId: string;
    workspaceId: string;
    cancelled: CancelledSessionQuestion[];
  }): void {
    this.announced.push(props);
  }
}
