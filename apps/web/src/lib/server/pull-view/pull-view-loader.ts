import { error, redirect, type ServerLoadEvent } from '@sveltejs/kit';
import { z } from 'zod';
import type { GithubFeed } from '#lib/api/github-feed-contracts.ts';
import { HttpGithubFeed } from '#lib/api/github-feed.ts';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import type {
  FoundPull,
  PullLiveState,
  PullViewState,
} from '#lib/pull-view/pull-view-types.ts';
import {
  MissionControlPullLiveReader,
  type PullLiveReader,
} from '#lib/server/pull-view/pull-live-reader.ts';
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
  Pick<ServerLoadEvent, 'params'>;

export interface PullViewPageData {
  pull: PullViewState;
  /** The conversation, read live. `failed` for any refusal, so the stored facts still render. `null` when the feed did not load. */
  live: PullLiveState | null;
}

/** Reads one pull request for its page from the stored feed, and its conversation live. A failed read never fails the page. */
export interface PullViewLoader {
  /** `/github/pulls/[id]`, for a signed-in person. Answers 404 for a pull request that isn't in their feed. */
  readonly pull: (event: PullViewPageEvent) => Promise<PullViewPageData>;
}

export class MissionControlPullViewLoader implements PullViewLoader {
  private readonly apiBaseUrl: string;
  private readonly liveReader: PullLiveReader;

  constructor(props: PullViewLoaderProps) {
    this.apiBaseUrl = pullViewLoaderPropsSchema.parse(props).apiBaseUrl;
    this.liveReader = new MissionControlPullLiveReader({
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

    const [feed, live] = await Promise.all([
      this.feed(event),
      this.liveReader.read({
        fetch: event.fetch,
        id,
      }),
    ]);
    if (feed === null) return { pull: { status: 'failed' }, live: null };

    const found = MissionControlPullViewLoader.find({ feed, id });
    if (found === null) error(404, notInFeed);
    return { pull: { status: 'loaded', found }, live };
  };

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
