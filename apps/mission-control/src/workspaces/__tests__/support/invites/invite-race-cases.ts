import { eq } from 'drizzle-orm';
import { expect, it } from 'vitest';

import type { InviteDeployment } from '#src/workspaces/__tests__/support/invites/invite-deployment.ts';
import { workspaceMemberTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

/** Two redemptions at the same moment spend a link once. */
export class InviteRaceCases {
  static define(deployment: () => InviteDeployment): void {
    InviteRaceCases.defineSigningUp(deployment);
    InviteRaceCases.defineJoining(deployment);
  }

  private static defineSigningUp(deployment: () => InviteDeployment): void {
    it('creates one account when two sign-ups use one link at once', async () => {
      const { token } = await deployment().invite();
      const first = await deployment().startSignUp({ token });
      const second = await deployment().startSignUp({
        token,
        email: 'katherine@example.com',
      });

      const answers = await deployment().together([
        () => first.finish(),
        () => second.finish(),
      ]);

      expect(answers.map(({ statusCode }) => statusCode).toSorted()).toEqual([
        200, 409,
      ]);
      expect(answers).toContainEqual(
        expect.objectContaining({
          body: expect.objectContaining({ code: 'INVITE_USED' }),
        }),
      );
      await expect(deployment().written()).resolves.toMatchObject({
        people: 2,
        members: 2,
        passkeys: 2,
        sessions: 2,
        spentInvites: 1,
      });
    });

    it('creates one account when two links are redeemed with one email at once', async () => {
      const one = await deployment().invite();
      const two = await deployment().invite();
      const first = await deployment().startSignUp({ token: one.token });
      const second = await deployment().startSignUp({ token: two.token });

      const answers = await deployment().together([
        () => first.finish(),
        () => second.finish(),
      ]);

      expect(answers.map(({ statusCode }) => statusCode).toSorted()).toEqual([
        200, 409,
      ]);
      expect(answers).toContainEqual(
        expect.objectContaining({
          body: expect.objectContaining({ code: 'INVITE_EMAIL_TAKEN' }),
        }),
      );
      await expect(deployment().written()).resolves.toMatchObject({
        people: 2,
        members: 2,
        spentInvites: 1,
      });
    });
  }

  private static defineJoining(deployment: () => InviteDeployment): void {
    it('adds one member when two people join with one link at once', async () => {
      const grace = await deployment().member('grace@example.com');
      const katherine = await deployment().member('katherine@example.com');
      const { workspaceId, token } = await deployment().inviteElsewhere();

      const answers = await deployment().together(
        [grace, katherine].map(
          (browser) => () =>
            deployment().send({ browser, path: '/join', body: { token } }),
        ),
      );

      expect(answers.map(({ statusCode }) => statusCode).toSorted()).toEqual([
        200, 409,
      ]);
      const members = await deployment()
        .database.system.select()
        .from(workspaceMemberTable)
        .where(eq(workspaceMemberTable.workspaceId, workspaceId));
      expect(members).toHaveLength(2);
    });

    it('spends a link once between a sign-up and a join', async () => {
      const grace = await deployment().member('grace@example.com');
      const { token } = await deployment().inviteElsewhere();
      const signUp = await deployment().startSignUp({
        token,
        email: 'katherine@example.com',
      });
      const before = await deployment().written();

      const answers = await deployment().together([
        () => signUp.finish(),
        () =>
          deployment().send({ browser: grace, path: '/join', body: { token } }),
      ]);

      expect(answers.map(({ statusCode }) => statusCode).toSorted()).toEqual([
        200, 409,
      ]);
      const after = await deployment().written();
      expect(after.members).toBe(before.members + 1);
      expect(after.spentInvites).toBe(before.spentInvites + 1);
    });
  }
}
