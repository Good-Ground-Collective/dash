import { and, eq, isNull } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { agentProfileTable } from '#src/agent-profiles/repositories/agent-profiles/agent-profiles-table.ts';
import { DrizzleClaudeTokenLoanRepository } from '#src/agent-profiles/repositories/claude-token-loans/claude-token-loan-repository.ts';
import { claudeTokenLoanTable } from '#src/agent-profiles/repositories/claude-token-loans/claude-token-loans-table.ts';
import type { InviteDeployment } from '#src/workspaces/__tests__/support/invites/invite-deployment.ts';
import { DepartureScene } from '#src/workspaces/__tests__/support/memberships/departure-scene.ts';
import { workspaceInviteTable } from '#src/workspaces/repositories/workspace-invites/workspace-invites-table.ts';
import { workspaceMemberTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

const holdWorkspace = 'select 1 from workspace for update';

/** Changes to a workspace's members that overlap, over Postgres. */
export class MembershipRaceCases {
  static define(deployment: () => InviteDeployment): void {
    describe('two owners acting at once', () => {
      it.each(['demotes', 'departs'] as const)(
        'keeps one owner when each %s themselves',
        async (act) => {
          await MembershipRaceCases.keepsOneOwner(deployment(), act);
        },
      );
    });

    describe('what a member starts as they are removed or demoted', () => {
      MembershipRaceCases.leavesNoOpenInvite(deployment);
      MembershipRaceCases.leavesNoLoan(deployment);
    });
  }

  private static async keepsOneOwner(
    deployment: InviteDeployment,
    act: 'demotes' | 'departs',
  ): Promise<void> {
    const scene = await DepartureScene.set(deployment);
    await scene.setRole(scene.graceId, 'owner');
    const url = `/api/workspaces/${scene.workspaceId}`;
    const requests = [
      { userId: scene.adaId, browser: deployment.ada },
      { userId: scene.graceId, browser: scene.grace },
    ].map(
      ({ userId, browser }) =>
        () =>
          deployment.call(
            act === 'demotes'
              ? {
                  method: 'PATCH',
                  url: `${url}/members/${userId}`,
                  browser,
                  body: { role: 'member' },
                }
              : { method: 'POST', url: `${url}/leave`, browser },
          ),
    );

    const answers = await deployment.together(requests, holdWorkspace);

    const refused = answers.filter(({ statusCode }) => statusCode === 409);
    expect(refused).toMatchObject([{ body: { code: 'WORKSPACE_LAST_OWNER' } }]);
    const owners = and(
      eq(workspaceMemberTable.workspaceId, scene.workspaceId),
      eq(workspaceMemberTable.role, 'owner'),
    );
    expect(
      await deployment.database.orm.$count(workspaceMemberTable, owners),
    ).toBe(1);
  }

  private static leavesNoOpenInvite(deployment: () => InviteDeployment): void {
    it.each(['removed', 'demoted'] as const)(
      'leaves no invite of an owner %s open',
      async (how) => {
        const scene = await DepartureScene.set(deployment());
        await scene.setRole(scene.graceId, 'owner');
        await deployment().switch({
          browser: scene.grace,
          workspaceId: scene.workspaceId,
        });

        await deployment().together(
          [
            () =>
              how === 'removed'
                ? scene.depart('removed')
                : scene.setRole(scene.graceId, 'member'),
            () =>
              deployment().send({
                browser: scene.grace,
                path: '',
                body: { role: 'owner' },
              }),
          ],
          MembershipRaceCases.holdMember(scene.graceId),
        );

        const open = and(
          eq(workspaceInviteTable.createdBy, scene.graceId),
          isNull(workspaceInviteTable.usedAt),
          isNull(workspaceInviteTable.revokedAt),
        );
        expect(
          await deployment().database.orm.$count(workspaceInviteTable, open),
        ).toBe(0);
      },
    );
  }

  private static leavesNoLoan(deployment: () => InviteDeployment): void {
    it('leaves no loan of theirs to the workspace’s agents', async () => {
      const scene = await DepartureScene.set(deployment());
      const { database } = deployment();
      const loans = new DrizzleClaudeTokenLoanRepository({ database });
      const lend = async () => {
        await loans
          .replace({
            workspaceId: scene.workspaceId,
            lenderUserId: scene.graceId,
            agentProfileId: scene.agentId,
            loans: [{ claudeTokenId: scene.tokenId, pinned: false }],
          })
          .catch(() => null);
        return { statusCode: 200, body: null };
      };

      await deployment().together(
        [() => scene.depart('removed'), lend],
        MembershipRaceCases.holdMember(scene.graceId),
      );

      const left = await database.orm
        .select()
        .from(claudeTokenLoanTable)
        .innerJoin(
          agentProfileTable,
          eq(agentProfileTable.id, claudeTokenLoanTable.agentProfileId),
        )
        .where(eq(agentProfileTable.workspaceId, scene.workspaceId));
      expect(left).toEqual([]);
    });
  }

  private static holdMember(userId: string): string {
    return `select 1 from workspace_member where user_id = '${userId}' for update`;
  }
}
