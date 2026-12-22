import type { StubAskPermission } from './stub-ask-permissions.ts';
import type { StubNeedsYouAsk } from './stub-needs-you-ask.ts';

/** An ask as the fixtures write it, a permission ask saying how many seconds from now it expires, which is negative once it has. */
export type StubAskBody = Omit<StubNeedsYouAsk, 'openedAt' | 'permission'> & {
  permission?: Omit<StubAskPermission, 'expiresAt'> & {
    expiresInSeconds: number;
  };
};

/** Gives the asks of one item the times they were asked and, for a permission ask, expire. */
export class StubAskDating {
  /** Each ask opened a minute before the one before it, starting at `openedAt`, with a permission ask expiring its `expiresInSeconds` from now. */
  static dated(asks: StubAskBody[], openedAt: string): StubNeedsYouAsk[] {
    return asks.map(({ permission, ...ask }, index) => {
      const dated: StubNeedsYouAsk = {
        ...structuredClone(ask),
        openedAt: new Date(Date.parse(openedAt) - index * 60_000).toISOString(),
      };

      if (permission !== undefined) {
        const { expiresInSeconds, ...fields } = permission;
        dated.permission = {
          ...fields,
          expiresAt: new Date(
            Date.now() + expiresInSeconds * 1000,
          ).toISOString(),
        };
      }
      return dated;
    });
  }
}
