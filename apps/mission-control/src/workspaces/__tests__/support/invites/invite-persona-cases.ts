import { eq } from 'drizzle-orm';
import { expect, it } from 'vitest';

import {
  sessionTable,
  verificationTable,
} from '#src/auth/repositories/auth-store/auth-store-table.ts';
import type { InviteDeployment } from '#src/workspaces/__tests__/support/invites/invite-deployment.ts';
import { workspaceInviteTable } from '#src/workspaces/repositories/workspace-invites/workspace-invites-table.ts';

/** A new person signing up through a link, and a signed-in person joining with one. */
export class InvitePersonaCases {
  static define(deployment: () => InviteDeployment): void {
    InvitePersonaCases.defineSigningUp(deployment);
    InvitePersonaCases.defineJoining(deployment);
  }

  private static defineSigningUp(deployment: () => InviteDeployment): void {
    it('signs a new person up into the workspace with the invite’s role', async () => {
      const { id, token } = await deployment().invite('owner');
      const workspaceId = await deployment().workspaceId();

      await expect(
        deployment().send({ path: '/preview', body: { token } }),
      ).resolves.toEqual({
        statusCode: 200,
        body: { workspaceName: 'Analytical Engines', role: 'owner' },
      });
      const ceremony = await deployment().startSignUp({ token });
      const grants = await deployment()
        .database.system.select()
        .from(verificationTable);
      expect(JSON.stringify(grants)).not.toContain(token);
      await expect(ceremony.finish()).resolves.toMatchObject({
        statusCode: 200,
      });

      const grace = await deployment().personId('grace@example.com');
      await expect(
        deployment().workspaces.membership({ userId: grace, workspaceId }),
      ).resolves.toMatchObject({ role: 'owner' });
      const sessions = await deployment()
        .database.system.select()
        .from(sessionTable)
        .where(eq(sessionTable.userId, grace));
      expect(sessions).toEqual([
        expect.objectContaining({ activeWorkspaceId: workspaceId }),
      ]);
      const [invite] = await deployment()
        .database.system.select()
        .from(workspaceInviteTable)
        .where(eq(workspaceInviteTable.id, id));
      expect(invite).toMatchObject({ usedBy: grace, usedAt: expect.any(Date) });
    });
  }

  private static defineJoining(deployment: () => InviteDeployment): void {
    it('lets a signed-in person join, switching them to the workspace', async () => {
      const grace = await deployment().member('grace@example.com');
      const { workspaceId, token } = await deployment().inviteElsewhere();

      await expect(
        deployment().send({ browser: grace, path: '/join', body: { token } }),
      ).resolves.toEqual({
        statusCode: 200,
        body: { workspaceId, switched: true },
      });

      const userId = await deployment().personId('grace@example.com');
      await expect(
        deployment().workspaces.membership({ userId, workspaceId }),
      ).resolves.toMatchObject({
        role: 'member',
        lastUsedAt: expect.any(Date),
      });
      const sessions = await deployment()
        .database.system.select()
        .from(sessionTable)
        .where(eq(sessionTable.userId, userId));
      expect(sessions).toEqual([
        expect.objectContaining({ activeWorkspaceId: workspaceId }),
      ]);
    });

    it('keeps an existing member’s role, spending the link and switching them', async () => {
      const workspaceId = await deployment().workspaceId();
      const { token } = await deployment().invite('member');

      await expect(
        deployment().send({
          browser: deployment().ada,
          path: '/join',
          body: { token },
        }),
      ).resolves.toEqual({
        statusCode: 200,
        body: { workspaceId, switched: true },
      });

      await expect(
        deployment().workspaces.membership({
          userId: await deployment().personId('ada@example.com'),
          workspaceId,
        }),
      ).resolves.toMatchObject({ role: 'owner' });
      await expect(deployment().written()).resolves.toMatchObject({
        members: 1,
        spentInvites: 1,
      });
    });
  }
}
