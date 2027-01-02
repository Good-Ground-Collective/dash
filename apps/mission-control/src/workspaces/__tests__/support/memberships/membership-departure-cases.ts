import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { claudeTokenLoanTable } from '#src/agent-profiles/repositories/claude-token-loans/claude-token-loans-table.ts';
import { claudeTokenTable } from '#src/agent-profiles/repositories/claude-tokens/claude-tokens-table.ts';
import {
  deviceCodeTable,
  sessionTable,
} from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { deviceTokenTable } from '#src/auth/repositories/device-tokens/device-tokens-table.ts';
import { jiraServiceAccountTable } from '#src/connections/repositories/jira-service-accounts/jira-service-accounts-table.ts';
import { jiraAppConnectionTable } from '#src/jira-agent-access/repositories/jira-app-connections/jira-app-connections-table.ts';
import type { InviteDeployment } from '#src/workspaces/__tests__/support/invites/invite-deployment.ts';
import { DepartureScene } from '#src/workspaces/__tests__/support/memberships/departure-scene.ts';
import { workspaceMemberTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';
import type { Departure } from '#src/workspaces/services/membership-changes/membership-changes.ts';

/** What leaving or being removed takes from a person over Postgres. */
export class MembershipDepartureCases {
  static define(deployment: () => InviteDeployment): void {
    describe.each(['removed', 'left'] as const)('a member who is %s', (how) => {
      MembershipDepartureCases.losesWhatTheWorkspaceHeld(deployment, how);
      MembershipDepartureCases.isRefused(deployment, how);
    });

    it('stays removed when something listening for departures fails', async () => {
      const scene = await DepartureScene.set(deployment());
      deployment().changes.onDeparture(async () =>
        Promise.reject(new TypeError('The task store is away')),
      );

      await expect(scene.depart('removed')).resolves.toMatchObject({
        statusCode: 204,
      });

      await expect(scene.members()).resolves.toHaveLength(1);
    });
  }

  private static losesWhatTheWorkspaceHeld(
    deployment: () => InviteDeployment,
    how: 'removed' | 'left',
  ): void {
    it('loses their loans, place and name on Jira agent access there, and keeps their tokens and everything elsewhere', async () => {
      const scene = await DepartureScene.set(deployment());
      await MembershipDepartureCases.addAgentAccess(deployment(), scene);
      const departures: Departure[] = [];
      deployment().changes.onDeparture(async (departure) => {
        departures.push(departure);
      });

      const answer = await scene.depart(how);

      expect(answer).toEqual({ statusCode: 204, body: null });
      await expect(scene.members()).resolves.toEqual([
        expect.objectContaining({ name: 'Ada Lovelace' }),
      ]);
      await MembershipDepartureCases.expectReleased(deployment(), scene);
      expect(departures).toEqual([
        { workspaceId: scene.workspaceId, userIds: [scene.graceId] },
      ]);
    });
  }

  /** A Jira service account and app connection Grace added to the workspace she is about to lose. */
  private static async addAgentAccess(
    deployment: InviteDeployment,
    scene: DepartureScene,
  ): Promise<void> {
    await deployment.database.system.insert(jiraServiceAccountTable).values({
      id: crypto.randomUUID(),
      workspaceId: scene.workspaceId,
      site: 'team.atlassian.net',
      cloudId: 'cloud',
      baseUrl: 'https://api.atlassian.com/ex/jira/cloud',
      clientId: 'client',
      sealedSecret: 'sealed',
      sealedAccessToken: 'sealed',
      accessTokenExpiresAt: new Date(),
      accountId: 'bot',
      accountName: 'Bot',
      missingPermissions: [],
      checkedAt: new Date(),
      addedBy: scene.graceId,
      createdAt: new Date(),
    });
    await deployment.database.system.insert(jiraAppConnectionTable).values({
      workspaceId: scene.workspaceId,
      site: 'team.atlassian.net',
      cloudId: 'cloud',
      connectedBy: scene.graceId,
      connectedAt: new Date(),
    });
  }

  private static async expectReleased(
    deployment: InviteDeployment,
    scene: DepartureScene,
  ): Promise<void> {
    const { system } = deployment.database;
    const loans = await system
      .select({ agentProfileId: claudeTokenLoanTable.agentProfileId })
      .from(claudeTokenLoanTable);
    expect(loans).toEqual([{ agentProfileId: scene.elsewhereAgentId }]);
    expect(await system.$count(claudeTokenTable)).toBe(1);
    const here = and(
      eq(sessionTable.userId, scene.graceId),
      eq(sessionTable.activeWorkspaceId, scene.workspaceId),
    );
    expect(await system.$count(sessionTable, here)).toBe(0);
    await expect(
      system
        .select({ active: deviceTokenTable.activeWorkspaceId })
        .from(deviceTokenTable),
    ).resolves.toEqual([{ active: null }]);
    expect(await system.$count(deviceCodeTable)).toBe(0);
    await expect(
      system
        .select({ addedBy: jiraServiceAccountTable.addedBy })
        .from(jiraServiceAccountTable),
    ).resolves.toEqual([{ addedBy: null }]);
    await expect(
      system
        .select({ connectedBy: jiraAppConnectionTable.connectedBy })
        .from(jiraAppConnectionTable),
    ).resolves.toEqual([{ connectedBy: null }]);
    const graces = eq(workspaceMemberTable.userId, scene.graceId);
    expect(await system.$count(workspaceMemberTable, graces)).toBe(1);
  }

  private static isRefused(
    deployment: () => InviteDeployment,
    how: 'removed' | 'left',
  ): void {
    it('is refused the workspace with the session and phone token they had', async () => {
      const scene = await DepartureScene.set(deployment());

      await scene.depart(how);

      const url = `/api/workspaces/${scene.workspaceId}/members`;
      for (const caller of [
        { browser: scene.grace },
        { headers: { authorization: `Bearer ${scene.phoneToken}` } },
      ]) {
        await expect(
          deployment().call({ method: 'GET', url, ...caller }),
        ).resolves.toMatchObject({
          statusCode: 404,
          body: { code: 'WORKSPACE_NOT_FOUND' },
        });
      }
    });
  }
}
