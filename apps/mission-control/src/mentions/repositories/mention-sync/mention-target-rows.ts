import type { MentionTarget } from '#src/mentions/contracts/mention-target.ts';

export interface MentionTargetRow {
  connectionId: string;
  workspaceId: string;
  provider: string;
  connectedBy: string | null;
  accountId: string;
  viewerLogin: string | null;
  jiraConnectionId: string | null;
  lastAttemptedAt: Date | null;
  lastSyncedAt: Date | null;
  windowStartedAt: Date | null;
}

export class MentionTargetRows {
  /** The connection as a target, or nothing for one that holds no credential for its provider or has no connecting person. */
  static target(row: MentionTargetRow): MentionTarget[] {
    const { connectedBy } = row;
    if (connectedBy === null) {
      return [];
    }
    const read = {
      connectionId: row.connectionId,
      workspaceId: row.workspaceId,
      connectedBy,
      lastAttemptedAt: row.lastAttemptedAt,
      lastSyncedAt: row.lastSyncedAt,
      windowStartedAt: row.windowStartedAt,
    };
    if (row.provider === 'github' && row.viewerLogin !== null) {
      return [{ ...read, provider: 'github', handle: row.viewerLogin }];
    }
    if (row.provider === 'jira' && row.jiraConnectionId !== null) {
      return [{ ...read, provider: 'jira', handle: row.accountId }];
    }
    return [];
  }
}
