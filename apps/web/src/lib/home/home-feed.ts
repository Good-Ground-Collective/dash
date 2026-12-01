import { z } from 'zod';
import type { AgentSession } from '#lib/agents/agent-session-contracts.ts';
import type {
  GithubFeedMyPullRequest,
  GithubFeedPullRequest,
} from '#lib/api/github-feed-contracts.ts';
import { type FeedRow, FeedRows } from '#lib/github-feed/feed-rows.ts';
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

/** The GitHub feed regrouped for Home: what waits on the viewer, and what landed in the last day. */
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

  /** Open pull requests waiting on the viewer's review, and the viewer's own open pull requests whose checks fail, newest first. A pull request that merged or closed is never listed, even when a stale read still calls it open. */
  get needsYou(): FeedRow[] {
    if (this.state.status === 'failed') return [];
    const { reviewRequests, myPullRequests, recentMerges } = this.state.feed;
    const landed = new Set(recentMerges.map((pull) => pull.id));
    const waiting = (pull: GithubFeedPullRequest): boolean =>
      pull.state === 'open' && pull.mergedAt === null && !landed.has(pull.id);

    const reviews = reviewRequests
      .filter((pull) => waiting(pull))
      .map((pull) => HomeFeed.reviewWaiting(pull));
    const failing = myPullRequests
      .filter((pull) => waiting(pull) && pull.checks?.state === 'failure')
      .map((pull) => HomeFeed.failingChecks(pull));

    return HomeFeed.newestFirst([...reviews, ...failing]);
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

  /** Leads with “Review” and keeps the “Draft” badge, so a draft doesn't read as ready to review. */
  private static reviewWaiting(pull: GithubFeedPullRequest): FeedRow {
    const row = FeedRows.reviewRequest(pull);
    return {
      ...row,
      badges: [{ label: 'Review', tone: 'warn' }, ...row.badges],
    };
  }

  /** “2 checks failing” is all the row needs to say; the review state waits until CI passes. */
  private static failingChecks(pull: GithubFeedMyPullRequest): FeedRow {
    const checks = FeedRows.pullChecks(pull);
    return {
      ...FeedRows.myPullRequest(pull),
      badges: checks === null ? [] : [checks],
    };
  }

  private static newestFirst(rows: FeedRow[]): FeedRow[] {
    return rows.toSorted(
      (a, b) => b.updatedAt.getTime() - a.updatedAt.getTime(),
    );
  }
}
