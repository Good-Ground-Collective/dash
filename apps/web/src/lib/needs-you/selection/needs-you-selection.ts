import { z } from 'zod';
import type { FeedRow } from '#lib/github-feed/feed-rows.ts';
import {
  type FeedStatus,
  type GithubFeedState,
  GithubFeedView,
} from '#lib/github-feed/feed-view.ts';
import type { NeedsYouItem } from '#lib/needs-you/needs-you-contracts.ts';
import { WaitingPullRequests } from '#lib/needs-you/selection/waiting-pull-requests.ts';

/** One thing waiting on the person: something Mission Control raised, or a pull request. */
export type NeedsYouEntry =
  | { source: 'item'; id: string; item: NeedsYouItem }
  | { source: 'pull'; id: string; row: FeedRow };

export const needsYouSelectionPropsSchema = z.object({
  items: z
    .custom<readonly NeedsYouItem[]>((value) => Array.isArray(value))
    .describe('The open items Mission Control raised, agents included.'),
  github: z.custom<GithubFeedState | null>().nullable(),
});

export type NeedsYouSelectionProps = z.input<
  typeof needsYouSelectionPropsSchema
>;

/** What needs the person, decided once for the bubble, Home's card and the Agents page. An agent that asked a question and one that stopped responding both count, because either needs a look. */
export class NeedsYouSelection {
  readonly entries: readonly NeedsYouEntry[];
  /** What the GitHub read behind the pull-request rows looked like: `failed` when Mission Control sent none, `null` when no read was made. */
  readonly feedStatus: FeedStatus | 'failed' | null;

  constructor(props: NeedsYouSelectionProps) {
    const valid = needsYouSelectionPropsSchema.parse(props);
    this.feedStatus =
      valid.github === null
        ? null
        : valid.github.status === 'failed'
          ? 'failed'
          : new GithubFeedView({ feed: valid.github.feed }).status;
    this.entries = [
      ...valid.items.map((item): NeedsYouEntry => ({
        source: 'item',
        id: item.id,
        item,
      })),
      ...WaitingPullRequests.of(valid.github).map((row): NeedsYouEntry => ({
        source: 'pull',
        id: `pull:${row.id}`,
        row,
      })),
    ];
  }

  get count(): number {
    return this.entries.length;
  }
}
