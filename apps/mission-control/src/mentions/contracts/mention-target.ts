/**
 * A guest connection read for mentions of its owner. `handle` is what the provider calls the
 * owner: the GitHub login the token acts as, or the Atlassian account id the site credential
 * acts as. `lastSyncedAt` is when a read last finished, null before the first.
 */
export interface MentionTarget {
  connectionId: string;
  provider: 'github' | 'jira';
  connectedBy: string;
  handle: string;
  lastAttemptedAt: Date | null;
  lastSyncedAt: Date | null;
}
