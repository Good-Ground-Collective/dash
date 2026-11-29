import { GithubFeedItems } from './github-feed-items.ts';

/** The releases for the CI tab's “Releases today”: one published at the request time and one a day and a half earlier. */
export class GithubFeedCiDay {
  static releases() {
    return [
      GithubFeedItems.release({
        repo: 'acme-labs/api',
        tag: 'v3.0.0',
        name: 'API 3.0.0',
        minutes: 0,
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
