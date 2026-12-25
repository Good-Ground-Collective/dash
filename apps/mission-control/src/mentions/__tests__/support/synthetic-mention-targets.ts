import { ada } from '#src/mentions/__tests__/support/synthetic-mentions.ts';
import type { MentionTarget } from '#src/mentions/contracts/mention-target.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

export const githubId = '00000000-0000-4000-8000-0000000000c1';
export const jiraId = '00000000-0000-4000-8000-0000000000c2';

/** Invented guest connections of Ada Example. */
export class SyntheticMentionTargets {
  static github(overrides: Partial<MentionTarget> = {}): MentionTarget {
    return {
      connectionId: githubId,
      workspaceId: foundingWorkspaceId,
      provider: 'github',
      connectedBy: ada.userId,
      handle: ada.login,
      lastAttemptedAt: null,
      lastSyncedAt: null,
      windowStartedAt: null,
      ...overrides,
    };
  }

  static jira(overrides: Partial<MentionTarget> = {}): MentionTarget {
    return SyntheticMentionTargets.github({
      connectionId: jiraId,
      provider: 'jira',
      handle: ada.accountId,
      ...overrides,
    });
  }
}
