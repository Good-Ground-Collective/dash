import { z } from 'zod';
import type { SinceYesterdayGroup } from '#lib/home/since-yesterday-group.ts';
import { SinceYesterdayGroups } from '#lib/home/since-yesterday-groups.ts';
import type { ObjectivesState } from '#lib/objectives/objectives-view.ts';
import {
  type FeedStatus,
  type GithubFeedState,
  GithubFeedView,
} from '#lib/github-feed/feed-view.ts';

export const homeFeedPropsSchema = z.object({
  state: z.custom<GithubFeedState>(),
  now: z.date(),
  objectives: z.custom<ObjectivesState | null>().optional(),
});

export type HomeFeedProps = z.input<typeof homeFeedPropsSchema>;

/** `failed` when Mission Control didn't send the feed. */
export type HomeFeedStatus = FeedStatus | 'failed';

/** The GitHub feed regrouped for Home: what landed in the last day. */
export class HomeFeed {
  private readonly state: GithubFeedState;
  private readonly now: Date;
  private readonly objectives: ObjectivesState | null;

  constructor(props: HomeFeedProps) {
    const valid = homeFeedPropsSchema.parse(props);
    this.state = valid.state;
    this.now = valid.now;
    this.objectives = valid.objectives ?? null;
  }

  get status(): HomeFeedStatus {
    if (this.state.status === 'failed') return 'failed';
    return new GithubFeedView({ feed: this.state.feed }).status;
  }

  /** The viewer's pull requests merged and the releases published in the past 24 hours, grouped by the epic they moved, with at most six items on top. */
  get sinceYesterday(): SinceYesterdayGroup[] {
    if (this.state.status === 'failed') return [];
    const { recentMerges, releases } = this.state.feed;

    return new SinceYesterdayGroups({
      merges: recentMerges,
      releases,
      objectives: this.objectives,
      now: this.now,
    }).groups;
  }
}
