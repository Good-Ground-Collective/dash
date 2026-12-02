import type {
  SiteMentionQuery,
  SiteMentions,
} from '#src/contracts/mentions/site-mentions-records.ts';

/**
 * Reads the comments on a site's recently updated issues that name the account a site
 * credential acts as. Rejects with `TrackerRateLimitedError` when the provider's budget for
 * the credential is used up.
 */
export interface SiteMentionReader {
  read(query: SiteMentionQuery): Promise<SiteMentions>;
}
