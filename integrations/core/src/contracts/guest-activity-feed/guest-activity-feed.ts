import type {
  GuestActivity,
  GuestActivityQuery,
} from '#src/contracts/guest-activity-feed/guest-activity-feed-records.ts';

/**
 * Reads what a person is involved in within one organization, with a token they gave. It sees
 * only what the token and the person can see, and never uses a webhook or anything installed
 * on the organization. Rejects with `GuestTokenRejectedError` when the provider no longer
 * accepts the token and `TrackerRateLimitedError` when its budget for the token is spent.
 */
export interface GuestActivityFeed {
  read(query: GuestActivityQuery): Promise<GuestActivity>;
}
