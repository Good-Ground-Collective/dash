import { and, eq, inArray, isNull } from 'drizzle-orm';

import { agentProfileTable } from '#src/agent-profiles/repositories/agent-profiles/agent-profiles-table.ts';
import { claudeTokenLoanTable } from '#src/agent-profiles/repositories/claude-token-loans/claude-token-loans-table.ts';
import {
  deviceCodeTable,
  sessionTable,
} from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { deviceTokenTable } from '#src/auth/repositories/device-tokens/device-tokens-table.ts';
import { jiraServiceAccountTable } from '#src/connections/repositories/jira-service-accounts/jira-service-accounts-table.ts';
import { jiraAppConnectionTable } from '#src/jira-agent-access/repositories/jira-app-connections/jira-app-connections-table.ts';
import type { Transaction } from '#src/workspaces/repositories/workspace-administration/workspace-roster-lock.ts';
import { workspaceInviteTable } from '#src/workspaces/repositories/workspace-invites/workspace-invites-table.ts';

/** A person who is losing their place in a workspace, or some of what it lets them do. */
export interface DepartingMember {
  transaction: Transaction;
  workspaceId: string;
  userId: string;
}

/** What a workspace stops holding for a person, written in the transaction that changes their membership. */
export class DepartingMemberRecords {
  /** Revokes the person's unused invite links into the workspace, so none can let anyone back in. */
  static async revokeInvites(member: DepartingMember): Promise<void> {
    await member.transaction
      .update(workspaceInviteTable)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(workspaceInviteTable.workspaceId, member.workspaceId),
          eq(workspaceInviteTable.createdBy, member.userId),
          isNull(workspaceInviteTable.usedAt),
          isNull(workspaceInviteTable.revokedAt),
        ),
      );
  }

  /**
   * Takes back what a person who is no longer a member left with the workspace: the Claude tokens
   * they lent its agents, which would otherwise work again if they rejoined, the bench pairings
   * they approved that no bench has collected, the place of their sessions and phones in it, and
   * their name on the Jira service accounts they added and the Dash apps for Jira they
   * connected. Their tokens, and their loans elsewhere, stay.
   */
  static async release(member: DepartingMember): Promise<void> {
    const { transaction, workspaceId, userId } = member;
    await transaction
      .delete(claudeTokenLoanTable)
      .where(
        and(
          eq(claudeTokenLoanTable.lenderUserId, userId),
          inArray(
            claudeTokenLoanTable.agentProfileId,
            transaction
              .select({ id: agentProfileTable.id })
              .from(agentProfileTable)
              .where(eq(agentProfileTable.workspaceId, workspaceId)),
          ),
        ),
      );

    await DepartingMemberRecords.forgetJiraAuthors(member);

    await transaction
      .delete(deviceCodeTable)
      .where(
        and(
          eq(deviceCodeTable.userId, userId),
          eq(deviceCodeTable.workspaceId, workspaceId),
        ),
      );

    await transaction
      .update(sessionTable)
      .set({ activeWorkspaceId: null })
      .where(
        and(
          eq(sessionTable.userId, userId),
          eq(sessionTable.activeWorkspaceId, workspaceId),
        ),
      );
    await transaction
      .update(deviceTokenTable)
      .set({ activeWorkspaceId: null })
      .where(
        and(
          eq(deviceTokenTable.userId, userId),
          eq(deviceTokenTable.activeWorkspaceId, workspaceId),
        ),
      );
  }

  private static async forgetJiraAuthors(
    member: DepartingMember,
  ): Promise<void> {
    const { transaction, workspaceId, userId } = member;
    await transaction
      .update(jiraServiceAccountTable)
      .set({ addedBy: null })
      .where(
        and(
          eq(jiraServiceAccountTable.workspaceId, workspaceId),
          eq(jiraServiceAccountTable.addedBy, userId),
        ),
      );
    await transaction
      .update(jiraAppConnectionTable)
      .set({ connectedBy: null })
      .where(
        and(
          eq(jiraAppConnectionTable.workspaceId, workspaceId),
          eq(jiraAppConnectionTable.connectedBy, userId),
        ),
      );
  }
}
