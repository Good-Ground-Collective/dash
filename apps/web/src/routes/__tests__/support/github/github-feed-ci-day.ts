import { GithubFeedItems } from './github-feed-items.ts';

/** The releases for the CI tab's “Releases today”: one published a minute ago and one a day and a half ago. */
export class GithubFeedCiDay {
  static releases() {
    return [
      GithubFeedItems.release({
        repo: 'acme-labs/api',
        tag: 'v3.0.0',
        name: 'API 3.0.0',
        minutes: 1,
      }),
      GithubFeedItems.release({
        repo: 'acme-labs/web',
        tag: 'v1.9.0',
        name: 'Web 1.9.0',
        minutes: 60 * 36,
      }),
    ];
  }
}
