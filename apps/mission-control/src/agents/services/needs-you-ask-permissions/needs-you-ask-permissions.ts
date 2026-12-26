import type { NeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import type { QuestionAnswerers } from '#src/questions/services/question-answerers/question-answerers.ts';

/** Marks on each permission ask in a person's Needs you whether they may answer it. */
export class NeedsYouAskPermissions {
  /** The items with `mayAnswer` set on every permission ask. Other asks and items are left as they are, since anyone who sees them may answer them. `userId` must already be known to be a member of `workspaceId`. */
  static async mark(props: {
    items: NeedsYouItem[];
    userId: string;
    workspaceId: string;
    answerers: QuestionAnswerers;
  }): Promise<NeedsYouItem[]> {
    const { userId, workspaceId, answerers } = props;
    return Promise.all(
      props.items.map(async (item) => {
        if (!('asks' in item) || item.asks === undefined) {
          return item;
        }
        const { reportedBy: principalId, sessionId } = item;
        const asks = await Promise.all(
          item.asks.map(async (ask) =>
            ask.permission === undefined
              ? ask
              : {
                  ...ask,
                  mayAnswer: await answerers.mayAnswer({
                    userId,
                    workspaceId,
                    principalId,
                    sessionId,
                    asksPermission: true,
                  }),
                },
          ),
        );
        return { ...item, asks };
      }),
    );
  }
}
