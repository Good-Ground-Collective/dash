import { GithubFeedItems } from '#support/github/github-feed-items.ts';

/** A review request in a repository with a long name that has nowhere to break, for the stub's `long-repo-name` feed. */
export class GithubFeedLongNameRequest {
  static readonly REPOSITORY = `acme-labs/${'unbrokenrepositoryname'.repeat(4)}`;
  static readonly NUMBER = 7;

  static all() {
    return [
      GithubFeedItems.pull({
        repo: GithubFeedLongNameRequest.REPOSITORY,
        number: GithubFeedLongNameRequest.NUMBER,
        title: 'Name things shorter',
        author: 'grace',
        minutes: 20,
      }),
    ];
  }
}
