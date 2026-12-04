import { error, redirect, type ServerLoadEvent } from '@sveltejs/kit';
import { z } from 'zod';
import type { GithubFeed } from '#lib/api/github-feed-contracts.ts';
import { HttpGithubFeed } from '#lib/api/github-feed.ts';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { HttpPullReviews } from '#lib/api/pull-reviews/pull-reviews.ts';
import { PullLinkedTickets } from '#lib/pull-view/pull-linked-tickets.ts';
import type {
  FoundPull,
  LinkedTicket,
  PullLiveState,
  PullPicksState,
  PullReviewStateData,
  PullViewState,
} from '#lib/pull-view/pull-view-types.ts';
import {
  MissionControlPullLiveReader,
  type PullLiveReader,
} from '#lib/server/pull-view/pull-live-reader.ts';
import {
  MissionControlPullPicksReader,
  type PullPicksReader,
} from '#lib/server/pull-view/pull-picks-reader.ts';
import {
  MissionControlObjectivePageReads,
  type ObjectivePageReads,
} from '#lib/server/objectives/objective-page-reads.ts';
import {
  type AuthPageLoadEvent,
  shellDataSchema,
} from '#lib/server/auth-page-loader.ts';

const notInFeed = 'That pull request isn’t in your GitHub feed.';

export const pullViewLoaderPropsSchema = z.object({
  apiBaseUrl: missionControlBaseUrlSchema,
});

export type PullViewLoaderProps = z.input<typeof pullViewLoaderPropsSchema>;

export type PullViewPageEvent = AuthPageLoadEvent &
  Pick<ServerLoadEvent, 'params' | 'url'>;

export interface PullViewPageData {
  pull: PullViewState;
  /** The conversation, read live. `failed` for any refusal, so the stored facts still render. `null` when the feed did not load. */
  live: PullLiveState | null;
  /** The issues the pull request closes, each with the epic and initiative that own it. A failed or skipped objectives read leaves the issues without placements. */
  linkedTickets: LinkedTicket[];
  /** Whether the person may review the pull request, and as whom. `null` when the feed did not load or Mission Control could not say, which disables reviewing instead of failing the page. */
  review: PullReviewStateData | null;
  /** The lines picked for the pull request. `failed` for any failed read, so the page still renders. `null` when the feed did not load. */
  picks: PullPicksState | null;
}

/** Reads one pull request for its page from the stored feed, and its conversation live. A failed read never fails the page. */
export interface PullViewLoader {
  /** `/github/pulls/[id]`, for a signed-in person. Answers 404 for a pull request that isn't in their feed. */
  readonly pull: (event: PullViewPageEvent) => Promise<PullViewPageData>;
}

export class MissionControlPullViewLoader implements PullViewLoader {
  private readonly apiBaseUrl: string;
  private readonly liveReader: PullLiveReader;
  private readonly picksReader: PullPicksReader;
  private readonly objectiveReads: ObjectivePageReads;

  constructor(props: PullViewLoaderProps) {
    this.apiBaseUrl = pullViewLoaderPropsSchema.parse(props).apiBaseUrl;
    this.liveReader = new MissionControlPullLiveReader({
      apiBaseUrl: this.apiBaseUrl,
    });
    this.picksReader = new MissionControlPullPicksReader({
      apiBaseUrl: this.apiBaseUrl,
    });
    this.objectiveReads = new MissionControlObjectivePageReads({
      apiBaseUrl: this.apiBaseUrl,
    });
  }

  readonly pull = async (
    event: PullViewPageEvent,
  ): Promise<PullViewPageData> => {
    const shell = shellDataSchema.parse(await event.parent());
    if (shell.viewer === null) redirect(303, '/sign-in');
    const id = event.params['id'];
    if (id === undefined) error(404, notInFeed);

    const [feed, live, picks] = await Promise.all([
      this.feed(event),
      this.liveReader.read({
        fetch: event.fetch,
        id,
      }),
      this.picksReader.read({ fetch: event.fetch, id }),
    ]);
    if (feed === null) {
      return {
        pull: { status: 'failed' },
        live: null,
        linkedTickets: [],
        review: null,
        picks: null,
      };
    }

    const found = MissionControlPullViewLoader.find({ feed, id });
    if (found === null) error(404, notInFeed);

    const [linkedTickets, review] = await Promise.all([
      this.linkedTickets({ event, found, live }),
      this.review({ event, id }),
    ]);
    return {
      pull: { status: 'loaded', found },
      live,
      linkedTickets,
      review,
      picks,
    };
  };

  /** `null` when Mission Control could not say, or did not in time. */
  private async review(props: {
    event: AuthPageLoadEvent;
    id: string;
  }): Promise<PullReviewStateData | null> {
    try {
      return await new HttpPullReviews({
        baseUrl: this.apiBaseUrl,
        fetch: props.event.fetch,
      }).state({ id: props.id });
    } catch (failure) {
      console.warn(
        `Mission Control did not send the review state: ${String(failure)}`,
      );
      return null;
    }
  }

  /** The objectives are only read when the pull request closes an issue, since nothing else needs them. */
  private async linkedTickets(props: {
    event: PullViewPageEvent;
    found: FoundPull;
    live: PullLiveState;
  }): Promise<LinkedTicket[]> {
    const { event, found, live } = props;
    const issues = PullLinkedTickets.issuesOf({ found, live });
    if (issues.length === 0) return [];

    const objectives = await this.objectiveReads.everyObjective(event);
    return new PullLinkedTickets({ found, live, objectives }).list();
  }

  /** `null` when Mission Control could not send the feed. */
  private async feed(event: AuthPageLoadEvent): Promise<GithubFeed | null> {
    try {
      return await new HttpGithubFeed({
        baseUrl: this.apiBaseUrl,
        fetch: event.fetch,
      }).get();
    } catch (failure) {
      console.warn(
        `Mission Control did not send the GitHub feed: ${String(failure)}`,
      );
      return null;
    }
  }

  /** The person's own copy comes first, because it names the failing checks. */
  private static find(props: {
    feed: GithubFeed;
    id: string;
  }): FoundPull | null {
    const { feed, id } = props;
    const mine = feed.myPullRequests.find((pull) => pull.id === id);
    if (mine !== undefined) return { source: 'mine', pull: mine };

    const review = feed.reviewRequests.find((pull) => pull.id === id);
    if (review !== undefined) return { source: 'review', pull: review };

    const merged = feed.recentMerges.find((pull) => pull.id === id);
    if (merged !== undefined) return { source: 'merged', pull: merged };
    return null;
  }
}
