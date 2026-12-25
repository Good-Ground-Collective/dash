import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { studioBench } from '#src/auth/__tests__/support/service-account-owner.ts';
import { ServedInvites } from '#src/workspaces/__tests__/support/invites/served-invites.ts';
import { createdInviteSchema } from '#src/workspaces/contracts/workspace-invite.ts';

/** Who may make, list, revoke and redeem a workspace's invites, over the in-memory stores. */
export class InviteManagementCases {
  static define(): void {
    let started: ServedInvites;
    beforeEach(async () => {
      started = await ServedInvites.start();
    });
    afterEach(async () => {
      await started.stop();
    });

    const served = (): ServedInvites => started;
    InviteManagementCases.defineMaking(served);
    InviteManagementCases.defineRefusing(served);
    InviteManagementCases.defineWithoutMembership(served);
    InviteManagementCases.defineRevoking(served);
    InviteManagementCases.defineJoining(served);
    InviteManagementCases.defineConfining(served);
  }

  private static async invite(
    served: ServedInvites,
  ): Promise<{ id: string; token: string }> {
    const made = await served.send({
      method: 'POST',
      path: '',
      cookie: served.ada,
      body: { role: 'member' },
    });
    return createdInviteSchema.parse(made.body);
  }

  private static defineMaking(served: () => ServedInvites): void {
    it('gives an owner the token once, expiring in seven days, and lists the invite without it', async () => {
      const made = await served().send({
        method: 'POST',
        path: '',
        cookie: served().ada,
        body: { role: 'owner' },
      });

      expect(made.statusCode).toBe(201);
      const created = createdInviteSchema.parse(made.body);
      expect(
        new Date(created.expiresAt).getTime() - Date.now(),
      ).toBeGreaterThan(7 * 24 * 60 * 60 * 1000 - 60_000);
      const listed = await served().send({
        method: 'GET',
        path: '',
        cookie: served().ada,
      });
      expect(listed.body).toEqual({
        invites: [
          { id: created.id, role: 'owner', expiresAt: created.expiresAt },
        ],
      });
      expect(listed.text).not.toContain(created.token);
      expect(
        JSON.stringify(served().accounts.tables.workspaceInvite),
      ).not.toContain(created.token);
    });
  }

  private static defineRefusing(served: () => ServedInvites): void {
    it('refuses a member who tries to make, list or revoke invites', async () => {
      const { id } = await InviteManagementCases.invite(served());
      const refused = {
        statusCode: 403,
        body: { code: 'WORKSPACE_PERMISSION_DENIED' },
      };
      const cookie = served().grace;

      await expect(
        served().send({
          method: 'POST',
          path: '',
          cookie,
          body: { role: 'owner' },
        }),
      ).resolves.toMatchObject(refused);
      await expect(
        served().send({ method: 'GET', path: '', cookie }),
      ).resolves.toMatchObject(refused);
      await expect(
        served().send({ method: 'DELETE', path: `/${id}`, cookie }),
      ).resolves.toMatchObject(refused);
      expect(served().accounts.tables.workspaceInvite).toHaveLength(1);
      expect(served().accounts.tables.workspaceInvite[0]?.revokedAt).toBeNull();
    });

    it('lets no service principal join', async () => {
      const { token } = await InviteManagementCases.invite(served());
      const bench = await served().accounts.createAccount({
        cookie: served().ada,
        account: studioBench,
      });
      const cookie = await served().accounts.forgeSession({
        userId: bench.serviceAccount.id,
      });

      await expect(
        served().send({
          method: 'POST',
          path: '/join',
          cookie,
          body: { token },
        }),
      ).resolves.toMatchObject({ statusCode: 401 });
      expect(served().accounts.tables.workspaceInvite[0]?.usedAt).toBeNull();
    });
  }

  private static defineWithoutMembership(served: () => ServedInvites): void {
    it('asks a signed-out caller to sign in', async () => {
      await expect(
        served().send({ method: 'GET', path: '' }),
      ).resolves.toMatchObject({ statusCode: 401 });
      await expect(
        served().send({ method: 'POST', path: '', body: { role: 'member' } }),
      ).resolves.toMatchObject({ statusCode: 401 });
    });

    it('refuses someone whose session names a workspace they have left', async () => {
      served().accounts.tables.workspaceMember.splice(0, 1);

      await expect(
        served().send({ method: 'GET', path: '', cookie: served().ada }),
      ).resolves.toMatchObject({
        statusCode: 409,
        body: { code: 'NO_ACTIVE_WORKSPACE' },
      });
      await expect(
        served().send({
          method: 'POST',
          path: '',
          cookie: served().ada,
          body: { role: 'member' },
        }),
      ).resolves.toMatchObject({
        statusCode: 409,
        body: { code: 'NO_ACTIVE_WORKSPACE' },
      });
      expect(served().accounts.tables.workspaceInvite).toEqual([]);
    });
  }

  private static defineRevoking(served: () => ServedInvites): void {
    it('revokes, and answers the same when asked again', async () => {
      const { id, token } = await InviteManagementCases.invite(served());
      const revoke = {
        method: 'DELETE',
        path: `/${id}`,
        cookie: served().ada,
      } as const;

      await expect(served().send(revoke)).resolves.toMatchObject({
        statusCode: 204,
      });
      await expect(served().send(revoke)).resolves.toMatchObject({
        statusCode: 204,
      });
      await expect(
        served().send({ method: 'POST', path: '/preview', body: { token } }),
      ).resolves.toMatchObject({
        statusCode: 410,
        body: { code: 'INVITE_REVOKED' },
      });
    });

    it('doesn’t revoke a used invite', async () => {
      const { id, token } = await InviteManagementCases.invite(served());
      await served().send({
        method: 'POST',
        path: '/join',
        cookie: served().grace,
        body: { token },
      });

      await expect(
        served().send({
          method: 'DELETE',
          path: `/${id}`,
          cookie: served().ada,
        }),
      ).resolves.toMatchObject({
        statusCode: 409,
        body: { code: 'INVITE_USED' },
      });
    });
  }

  private static defineJoining(served: () => ServedInvites): void {
    it('answers a join it couldn’t switch to as joined, leaving the workspace unused', async () => {
      const { token } = await InviteManagementCases.invite(served());
      const cookie = await served().accounts.signIn({
        email: 'katherine@example.com',
        inNoWorkspace: true,
      });
      const userId = served().accounts.personIdOf({
        email: 'katherine@example.com',
      });
      const workspaceId =
        served().accounts.tables.workspaceInvite[0]!.workspaceId;
      vi.spyOn(
        served().accounts.auth.identity,
        'switchWorkspace',
      ).mockResolvedValue(false);

      await expect(
        served().send({
          method: 'POST',
          path: '/join',
          cookie,
          body: { token },
        }),
      ).resolves.toMatchObject({
        statusCode: 200,
        body: { workspaceId, switched: false },
      });
      await expect(
        served().accounts.workspaces.membership({ userId, workspaceId }),
      ).resolves.toMatchObject({ role: 'member', lastUsedAt: null });
      expect(served().accounts.tables.workspaceInvite[0]).toMatchObject({
        usedBy: userId,
        usedAt: expect.any(Date),
      });
    });
  }

  private static defineConfining(served: () => ServedInvites): void {
    it('answers not found for another workspace’s invite and for an id that isn’t one', async () => {
      const elsewhere = await served().accounts.workspaces.create({
        name: 'Compilers',
        ownerUserId: served().accounts.personIdOf({
          email: 'grace@example.com',
        }),
      });
      const theirs = await served().accounts.invites.create({
        workspaceId: elsewhere.id,
        role: 'member',
        tokenHash: 'theirs',
        createdBy: served().accounts.personIdOf({ email: 'grace@example.com' }),
        expiresAt: new Date(Date.now() + 60_000),
      });

      for (const id of [theirs.id, 'not-an-id']) {
        await expect(
          served().send({
            method: 'DELETE',
            path: `/${id}`,
            cookie: served().ada,
          }),
        ).resolves.toMatchObject({
          statusCode: 404,
          body: { code: 'INVITE_NOT_FOUND' },
        });
      }
      expect(served().accounts.tables.workspaceInvite[0]?.revokedAt).toBeNull();
    });
  }
}
