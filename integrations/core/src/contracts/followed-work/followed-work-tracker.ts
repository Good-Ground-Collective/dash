import type { SiteLogin } from '#src/contracts/site-login/site-login.ts';
import type { TrackerSnapshot } from '#src/contracts/task-tracker-records.ts';

/**
 * The fields a space's tickets take priority and due date from. An absent one is the tracker's
 * own, and a null due date field reads no due date.
 */
export interface TicketFieldIds {
  priorityFieldId?: string | undefined;
  dueDateFieldId?: string | null | undefined;
}

/** The mapped fields of each space, by space key. A space that isn't listed has none mapped. */
export interface FollowedWorkFieldMapping {
  bySpace: Readonly<Record<string, TicketFieldIds>>;
}

/**
 * Reads the ideas, epics and tickets a person follows on one of their sites, as initiatives,
 * epics and tickets. Only the followed keys, what links to them and their children are read.
 * A followed key the site says does not exist, or the account cannot see, is left out and
 * listed in the snapshot's `droppedKeys`. Rejects with `TrackerRateLimitedError` when the
 * provider's budget for the credential is used up.
 */
export interface FollowedWorkTracker {
  read(
    props: {
      site: string;
      followedKeys: readonly string[];
      fieldMapping?: FollowedWorkFieldMapping | undefined;
    } & SiteLogin,
  ): Promise<TrackerSnapshot>;
}
