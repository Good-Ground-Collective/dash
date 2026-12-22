import { reporterId } from '#src/push/__tests__/support/needs-you-events.ts';
import type { PushNotification } from '#src/push/contracts/push-notification.ts';

/** What a notification of a plain Needs you item carries for the iPhone app, for tests to compare against. */
export class ExpectedContext {
  /** The context of an item that is not a permission ask or a single-select question; the thread is the kind unless given. */
  static of(props: {
    id: string;
    kind: string;
    threadId?: string;
  }): Pick<
    PushNotification,
    'category' | 'itemId' | 'kind' | 'threadId' | 'collapseId'
  > {
    return {
      category: 'NEEDS_YOU',
      itemId: props.id,
      kind: props.kind,
      threadId: props.threadId ?? props.kind,
      collapseId: props.id,
    };
  }

  /** The context of a question the default fixture session asked. */
  static asked(id: string) {
    return ExpectedContext.of({
      id,
      kind: 'needs_input',
      threadId: `${reporterId}:session-1`,
    });
  }
}
