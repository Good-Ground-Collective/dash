import type { TrackerSnapshot } from '#src/contracts/task-tracker-records.ts';

/**
 * Reads the ideas, epics and tickets a person follows on one of their sites, as initiatives,
 * epics and tickets. Only the followed keys, what links to them and their children are read.
 * A followed key the site says does not exist, or the account cannot see, is left out and
 * listed in the snapshot's `droppedKeys`. Rejects with `TrackerRateLimitedError` when the
 * provider's budget for the credential is used up.
 */
export interface FollowedWorkTracker {
  read(props: {
    site: string;
    email: string;
    token: string;
    followedKeys: readonly string[];
  }): Promise<TrackerSnapshot>;
}
