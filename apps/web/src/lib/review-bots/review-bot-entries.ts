import type { GithubFeedConnection } from '#lib/api/github-feed-contracts.ts';

export type AddedReviewBot =
  | { outcome: 'added'; logins: string[] }
  | { outcome: 'blank' }
  | { outcome: 'listed'; login: string };

/** How Settings words and edits a connection's list of review bots. Mission Control has the last word on what a login may be. */
export class ReviewBotEntries {
  /** A login as Mission Control keeps it: trimmed, lowercase, without a `[bot]` suffix. */
  static normalize(input: string): string {
    return input
      .trim()
      .toLowerCase()
      .replace(/\[bot\]$/u, '');
  }

  /** The list with `input` added last, or why it was not: nothing typed, or already listed. */
  static adding(props: {
    logins: readonly string[];
    input: string;
  }): AddedReviewBot {
    const login = ReviewBotEntries.normalize(props.input);
    if (login === '') {
      return { outcome: 'blank' };
    }
    if (props.logins.includes(login)) {
      return { outcome: 'listed', login };
    }
    return { outcome: 'added', logins: [...props.logins, login] };
  }

  static removing(props: {
    logins: readonly string[];
    login: string;
  }): string[] {
    return props.logins.filter((login) => login !== props.login);
  }

  /** How the connection was made: the GitHub App installed on an organisation or account, or a person's own token. */
  static kindLabel(kind: GithubFeedConnection['kind']): string {
    return kind === 'owned' ? 'GitHub App' : 'Guest token';
  }

  /** What to tell the person when a save or load failed, given the status Mission Control refused with, or `null` when it did not answer. */
  static failure(status: number | null): string {
    if (status === 400) {
      return 'GitHub does not allow that as a login. Use letters, digits and single hyphens, up to 39 characters.';
    }
    if (status === 404) {
      return 'This connection is no longer yours to change. Reload the page.';
    }
    return 'Review bots could not be saved. Try again in a moment.';
  }

  /** The line under a connection's list, saying whose list it is. */
  static provenance(props: { saved: boolean; count: number }): string {
    if (!props.saved) {
      return 'The default review bot, until you change this list.';
    }
    return props.count === 0
      ? 'No review bots, so no bot verdicts on this connection.'
      : 'Reviews by these bots show as bot verdicts.';
  }
}
