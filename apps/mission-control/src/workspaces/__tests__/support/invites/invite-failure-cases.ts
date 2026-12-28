import { expect, it } from 'vitest';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import type { InviteDeployment } from '#src/workspaces/__tests__/support/invites/invite-deployment.ts';

/** A sign-up or join that fails leaves no account, membership, session or spent invite behind. */
export class InviteFailureCases {
  static define(deployment: () => InviteDeployment): void {
    InviteFailureCases.defineFailedWrites(deployment);
    InviteFailureCases.defineTakenEmails(deployment);
  }

  private static defineFailedWrites(deployment: () => InviteDeployment): void {
    it.each([
      { table: 'workspace_invite', rule: 'used_at is null' },
      { table: 'workspace_member', rule: 'false' },
      { table: 'passkey', rule: 'false' },
      { table: 'session', rule: 'false' },
    ])(
      'leaves nothing behind when sign-up fails writing $table',
      async ({ table, rule }) => {
        const { token } = await deployment().invite();
        const ceremony = await deployment().startSignUp({ token });
        const before = await deployment().written();

        const answer = await deployment().refusing({
          table,
          rule,
          work: () => ceremony.finish(),
        });

        expect(answer.statusCode).toBe(500);
        await expect(deployment().written()).resolves.toEqual(before);
      },
    );

    it('neither spends the link nor adds a member when a join fails', async () => {
      const grace = await deployment().member('grace@example.com');
      const { token } = await deployment().inviteElsewhere();
      const before = await deployment().written();

      const answer = await deployment().refusing({
        table: 'workspace_member',
        rule: 'false',
        work: () =>
          deployment().send({ browser: grace, path: '/join', body: { token } }),
      });

      expect(answer.statusCode).toBe(500);
      await expect(deployment().written()).resolves.toEqual(before);
    });
  }

  private static defineTakenEmails(deployment: () => InviteDeployment): void {
    it('refuses an email that already has an account, at begin and at completion', async () => {
      const { token } = await deployment().invite();
      const taken = { code: 'INVITE_EMAIL_TAKEN' };

      const begun = await deployment().begin({
        browser: deployment().browser(),
        token,
        email: 'ADA@example.com',
      });
      expect(begun.status).toBe(409);
      await expect(begun.json()).resolves.toMatchObject(taken);

      const ceremony = await deployment().startSignUp({ token });
      await deployment()
        .database.system.insert(userTable)
        .values({ name: 'Grace', email: 'grace@example.com' });
      await expect(ceremony.finish()).resolves.toMatchObject({
        statusCode: 409,
        body: taken,
      });
      await expect(deployment().written()).resolves.toMatchObject({
        people: 2,
        members: 1,
        spentInvites: 0,
      });
    });
  }
}
