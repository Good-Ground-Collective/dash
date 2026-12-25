/**
 * A guest connection read for mentions of its owner. `handle` is what the provider calls the
 * owner: the GitHub login the token acts as, or the Atlassian account id the site credential
 * acts as. `lastSyncedAt` is when a read last finished, or where a cut-short read stopped,
 * null before the first. `windowStartedAt` is where the window of a cut-short read began,
 * null when no read is being continued.
 */
export interface MentionTarget {
  connectionId: string;
  workspaceId: string;
  provider: 'github' | 'jira';
  connectedBy: string;
  handle: string;
  lastAttemptedAt: Date | null;
  lastSyncedAt: Date | null;
  windowStartedAt: Date | null;
}
