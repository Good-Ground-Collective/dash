import type { GithubFeedConnection } from '#lib/api/github-feed-contracts.ts';

/** How Settings names the kinds of GitHub connection, in every list that has a section per connection. */
export class GithubConnectionKinds {
  /** How the connection was made: the GitHub App installed on an organisation or account, or a person's own token. */
  static label(kind: GithubFeedConnection['kind']): string {
    return kind === 'owned' ? 'GitHub App' : 'Guest token';
  }
}
