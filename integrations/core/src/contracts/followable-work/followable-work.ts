import type { FollowableWork } from '#src/contracts/followable-work/followable-work-records.ts';
import type { SiteLogin } from '#src/contracts/site-login/site-login.ts';

/**
 * Finds the ideas and epics a person may choose to follow on one of their sites, by key or
 * words of the summary. Answers at most `maxFollowableWorkMatches`, the most recently changed
 * first. Rejects with `SiteCredentialsRejectedError` when the site refuses the login, and
 * `SiteUnavailableError` when it gives no usable answer.
 */
export interface FollowableWorkSearch {
  find(
    props: { site: string; text: string } & SiteLogin,
  ): Promise<FollowableWork[]>;
}
