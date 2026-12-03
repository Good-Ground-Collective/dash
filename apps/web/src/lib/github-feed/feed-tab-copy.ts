import type { GithubTabKey } from '#lib/github-feed/feed-view.ts';

/** The label of each GitHub page tab. A tab is one entry in `githubTabKeys` and one here. */
export const tabCopy = {
  review: 'Review requests',
  mine: 'My PRs',
  assigned: 'Assigned',
  ci: 'CI',
} satisfies Record<GithubTabKey, string>;
