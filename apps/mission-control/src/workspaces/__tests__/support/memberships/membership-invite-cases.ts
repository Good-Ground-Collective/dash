import { describe, expect, it } from 'vitest';

import type { InviteDeployment } from '#src/workspaces/__tests__/support/invites/invite-deployment.ts';
import { DepartureScene } from '#src/workspaces/__tests__/support/memberships/departure-scene.ts';
import { createdInviteSchema } from '#src/workspaces/contracts/workspace-invite.ts';

const revoked = { statusCode: 410, body: { code: 'INVITE_REVOKED' } };

/** The invite links of an owner who may no longer make them, over Postgres. */
export class MembershipInviteCases {
  static define(deployment: () => InviteDeployment): void {
    describe.each(['removed', 'demoted'] as const)(
      'the invite link of an owner who is %s',
      (how) => {
        it('answers INVITE_REVOKED to a new person and to someone signed in', async () => {
          const scene = await DepartureScene.set(deployment());
          const token = await MembershipInviteCases.linkOfGrace(
            deployment(),
            scene,
          );

          await (how === 'removed'
            ? scene.depart('removed')
            : scene.setRole(scene.graceId, 'member'));

          await expect(
            deployment().send({ path: '/preview', body: { token } }),
          ).resolves.toMatchObject(revoked);
          await expect(
            deployment().begin({
              browser: deployment().browser(),
              token,
              email: 'newcomer@example.com',
            }),
          ).resolves.toMatchObject({ status: 410 });
          await expect(
            deployment().send({
              path: '/join',
              browser: scene.grace,
              body: { token },
            }),
          ).resolves.toMatchObject(revoked);
        });
      },
    );
  }

  private static async linkOfGrace(
    deployment: InviteDeployment,
    scene: DepartureScene,
  ): Promise<string> {
    await scene.setRole(scene.graceId, 'owner');
    await deployment.switch({
      browser: scene.grace,
      workspaceId: scene.workspaceId,
    });
    const made = await deployment.send({
      browser: scene.grace,
      path: '',
      body: { role: 'owner' },
    });
    return createdInviteSchema.parse(made.body).token;
  }
}
