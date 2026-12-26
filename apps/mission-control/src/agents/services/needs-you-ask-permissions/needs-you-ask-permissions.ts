import type { NeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import type { QuestionAnswerers } from '#src/questions/services/question-answerers/question-answerers.ts';

/** Marks on each permission ask in a person's Needs you whether they may answer it. */
export class NeedsYouAskPermissions {
  /** The items with `mayAnswer` set on every permission ask, looked up once for each account and session. Other asks and items are left as they are, since anyone who sees them may answer them. `userId` must already be known to be a member of `workspaceId`. */
  static async mark(props: {
    items: NeedsYouItem[];
    userId: string;
    workspaceId: string;
    answerers: QuestionAnswerers;
  }): Promise<NeedsYouItem[]> {
    const { userId, workspaceId, answerers } = props;
    const lookups = new Map<string, Promise<boolean>>();
    const mayAnswer = (asker: {
      principalId: string;
      sessionId: string;
    }): Promise<boolean> => {
      const key = `${asker.principalId}:${asker.sessionId}`;
      const lookup =
        lookups.get(key) ??
        answerers.mayAnswer({
          ...asker,
          userId,
          workspaceId,
          asksPermission: true,
        });
      lookups.set(key, lookup);
      return lookup;
    };

    return Promise.all(
      props.items.map(async (item) => {
        if (!('asks' in item) || item.asks === undefined) {
          return item;
        }
        const asker = {
          principalId: item.reportedBy,
          sessionId: item.sessionId,
        };
        const asks = await Promise.all(
          item.asks.map(async (ask) =>
            ask.permission === undefined
              ? ask
              : { ...ask, mayAnswer: await mayAnswer(asker) },
          ),
        );
        return { ...item, asks };
      }),
    );
  }
}
