import type { GithubFeedState } from '#lib/github-feed/feed-view.ts';

/** A GitHub connection the person owns, which is what a Project can be followed from. */
export interface GithubFollowConnection {
  id: string;
  accountLogin: string;
}

/** The connections Track new offers a GitHub picker for, or that they could not be loaded. */
export type GithubFollowConnectionsState =
  | { status: 'loaded'; connections: GithubFollowConnection[] }
  | { status: 'failed' };

/** Reads the owned connections out of the GitHub feed. Guest connections can't be followed from. */
export class GithubFollowConnections {
  static from(feed: GithubFeedState | null): GithubFollowConnectionsState {
    if (feed?.status !== 'loaded') return { status: 'failed' };
    return {
      status: 'loaded',
      connections: feed.feed.connections
        .filter(({ kind }) => kind === 'owned')
        .map(({ id, accountLogin }) => ({ id, accountLogin })),
    };
  }
}
