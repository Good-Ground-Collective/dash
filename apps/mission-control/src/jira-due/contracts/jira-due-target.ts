/** A Jira connection whose due issues Dash reads, as the sync sees it. */
export interface JiraDueTarget {
  connectionId: string;
  connectedBy: string;
  lastAttemptedAt: Date | null;
  rateLimitedUntil: Date | null;
}
