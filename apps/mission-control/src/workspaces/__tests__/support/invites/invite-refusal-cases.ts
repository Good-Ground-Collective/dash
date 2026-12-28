import { expect, it } from 'vitest';

import type { InviteDeployment } from '#src/workspaces/__tests__/support/invites/invite-deployment.ts';
import { workspaceInviteTable } from '#src/workspaces/repositories/workspace-invites/workspace-invites-table.ts';

/** The ways a link stops working between being made and being redeemed. */
const spoiled = [
  {
    state: 'expired',
    change: { expiresAt: new Date(0) },
    code: 'INVITE_EXPIRED',
    status: 410,
  },
  {
    state: 'used',
    change: { usedAt: new Date(0) },
    code: 'INVITE_USED',
    status: 409,
  },
  {
    state: 'revoked',
    change: { revokedAt: new Date(0) },
    code: 'INVITE_REVOKED',
    status: 410,
  },
];

/** Every step of redeeming a link that can't be used says why, and writes nothing. */
export class InviteRefusalCases {
  static define(deployment: () => InviteDeployment): void {
    InviteRefusalCases.defineBeforeSignUp(deployment);
    InviteRefusalCases.defineAtCompletion(deployment);
  }

  private static defineBeforeSignUp(deployment: () => InviteDeployment): void {
    it.each(spoiled)(
      'refuses an $state link at preview, begin and join',
      async ({ change, code, status }) => {
        const { token } = await deployment().invite();
        await deployment().spoil(change);
        const before = await deployment().written();
        const refused = { statusCode: status, body: { code } };

        await expect(
          deployment().send({ path: '/preview', body: { token } }),
        ).resolves.toMatchObject(refused);
        const begun = await deployment().begin({
          browser: deployment().browser(),
          token,
        });
        expect(begun.status).toBe(status);
        await expect(begun.json()).resolves.toMatchObject({ code });
        await expect(
          deployment().send({
            browser: deployment().ada,
            path: '/join',
            body: { token },
          }),
        ).resolves.toMatchObject(refused);
        await expect(deployment().written()).resolves.toEqual(before);
      },
    );

    it('refuses a link nobody made at preview, begin and join', async () => {
      const token = 'not-a-link';
      const refused = { statusCode: 404, body: { code: 'INVITE_UNKNOWN' } };

      await expect(
        deployment().send({ path: '/preview', body: { token } }),
      ).resolves.toMatchObject(refused);
      const begun = await deployment().begin({
        browser: deployment().browser(),
        token,
      });
      await expect(begun.json()).resolves.toMatchObject({
        code: 'INVITE_UNKNOWN',
      });
      await expect(
        deployment().send({
          browser: deployment().ada,
          path: '/join',
          body: { token },
        }),
      ).resolves.toMatchObject(refused);
    });
  }

  private static defineAtCompletion(deployment: () => InviteDeployment): void {
    it.each(spoiled)(
      'refuses at completion a link $state since sign-up began',
      async ({ change, code, status }) => {
        const { token } = await deployment().invite();
        const ceremony = await deployment().startSignUp({ token });
        await deployment().spoil(change);
        const before = await deployment().written();

        await expect(ceremony.finish()).resolves.toMatchObject({
          statusCode: status,
          body: { code },
        });
        await expect(deployment().written()).resolves.toEqual(before);
      },
    );

    it('refuses at completion a link that no longer exists', async () => {
      const { token } = await deployment().invite();
      const ceremony = await deployment().startSignUp({ token });
      await deployment().database.system.delete(workspaceInviteTable);

      await expect(ceremony.finish()).resolves.toMatchObject({
        statusCode: 404,
        body: { code: 'INVITE_UNKNOWN' },
      });
      await expect(deployment().written()).resolves.toMatchObject({
        people: 1,
      });
    });
  }
}
