import { GithubFeedItems } from '#support/github/github-feed-items.ts';

/** Review requests opened by bot accounts, for the stub's `dependency-updates` feed. */
export class GithubFeedBotRequests {
  /** Two dependency bumps: one the feed flags as a bot's, one only its `[bot]` login gives away. */
  static all() {
    const pull = GithubFeedItems.pull;
    return [
      pull({
        repo: 'acme-labs/api',
        number: 501,
        title: 'Bump left-pad from 1.3.0 to 1.3.1',
        author: 'bumpbot',
        authorIsBot: true,
        minutes: 60,
      }),
      pull({
        repo: 'acme-labs/web',
        number: 502,
        title: 'Update lint-rules to v9',
        author: 'patchbot[bot]',
        minutes: 30,
      }),
    ];
  }
}
