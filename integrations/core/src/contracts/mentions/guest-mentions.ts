import type {
  GuestMentionQuery,
  GuestMentions,
} from '#src/contracts/mentions/guest-mentions-records.ts';

/**
 * Reads the text in one organization that names a person, with a token they gave. It sees
 * only what the token and the person can see, and uses only reads. Rejects with
 * `GuestTokenRejectedError` when the provider no longer accepts the token and
 * `TrackerRateLimitedError` when its budget for the token is spent.
 */
export interface GuestMentionReader {
  read(query: GuestMentionQuery): Promise<GuestMentions>;
}
