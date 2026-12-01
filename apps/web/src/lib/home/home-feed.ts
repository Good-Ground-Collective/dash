import { z } from 'zod';
import type { AgentSession } from '#lib/agents/agent-session-contracts.ts';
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
  agentSessions: z.custom<readonly AgentSession[]>().optional(),
});

export type HomeFeedProps = z.input<typeof homeFeedPropsSchema>;

/** `failed` when Mission Control didn't send the feed. */
export type HomeFeedStatus = FeedStatus | 'failed';

/** The GitHub feed regrouped for Home: what landed in the last day. */
export class HomeFeed {
  private readonly state: GithubFeedState;
  private readonly now: Date;
  private readonly objectives: ObjectivesState | null;
  private readonly agentSessions: readonly AgentSession[];

  constructor(props: HomeFeedProps) {
    const valid = homeFeedPropsSchema.parse(props);
    this.state = valid.state;
    this.now = valid.now;
    this.objectives = valid.objectives ?? null;
    this.agentSessions = valid.agentSessions ?? [];
  }

  get status(): HomeFeedStatus {
    if (this.state.status === 'failed') return 'failed';
    return new GithubFeedView({ feed: this.state.feed }).status;
  }

  /** What happened in the past 24 hours: the viewer's pull requests merged, the releases published and the agent sessions completed, grouped by the epic they moved, with at most six items on top. Finished agent sessions don't depend on GitHub, so when the feed isn't ready they stand alone. */
  get sinceYesterday(): SinceYesterdayGroup[] {
    const { recentMerges, releases } =
      this.state.status === 'loaded' && this.status === 'ready'
        ? this.state.feed
        : { recentMerges: [], releases: [] };

    return new SinceYesterdayGroups({
      merges: recentMerges,
      releases,
      objectives: this.objectives,
      agentSessions: [...this.agentSessions],
      now: this.now,
    }).groups;
  }
}
