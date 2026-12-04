import type { WatchedState } from '#src/github-feed/contracts/watched-checks.ts';

/** How a default branch's watched checks add up. Checks nobody watches never count. */
export class WatchedStateRollup {
  /**
   * `complete` says every check on the head was read. Watched checks that all passed are
   * `passing` only then; when some checks were left unread, the head is `pending` until a
   * read sees them, since a failure among them would otherwise show as a pass. A visible
   * failure is `failing` either way.
   */
  static of(
    checks: readonly {
      watched: boolean;
      state: 'success' | 'failure' | 'pending' | 'neutral' | 'skipped';
    }[],
    complete = true,
  ): WatchedState {
    const watched = checks.filter((check) => check.watched);
    if (watched.length === 0) {
      return 'none';
    }
    if (watched.some(({ state }) => state === 'failure')) {
      return 'failing';
    }
    if (!complete || watched.some(({ state }) => state === 'pending')) {
      return 'pending';
    }
    return 'passing';
  }
}
