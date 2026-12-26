import { describe, expect, it } from 'vitest';

import type { InviteDeployment } from '#src/workspaces/__tests__/support/invites/invite-deployment.ts';
import { DepartureScene } from '#src/workspaces/__tests__/support/memberships/departure-scene.ts';

const lastOwner = { statusCode: 409, body: { code: 'WORKSPACE_LAST_OWNER' } };

/** Listing, renaming and changing roles over Postgres. */
export class MembershipRosterCases {
  static define(deployment: () => InviteDeployment): void {
    describe('the roster routes', () => {
      MembershipRosterCases.listsAndChanges(deployment);
      MembershipRosterCases.keepsAnOwner(deployment);
      MembershipRosterCases.knowsMembers(deployment);
    });
  }

  private static listsAndChanges(deployment: () => InviteDeployment): void {
    it('list the members in the order they joined, rename, and change a role', async () => {
      const scene = await DepartureScene.set(deployment());
      const url = `/api/workspaces/${scene.workspaceId}`;

      await expect(scene.members()).resolves.toEqual([
        { userId: scene.adaId, name: expect.any(String), role: 'owner' },
        { userId: scene.graceId, name: 'Grace Hopper', role: 'member' },
      ]);
      await expect(
        deployment().call({
          method: 'PATCH',
          url,
          browser: deployment().ada,
          body: { name: ' Engines ' },
        }),
      ).resolves.toEqual({
        statusCode: 200,
        body: { id: scene.workspaceId, name: 'Engines' },
      });
      for (const role of ['owner', 'owner', 'member']) {
        await expect(scene.setRole(scene.graceId, role)).resolves.toEqual({
          statusCode: 200,
          body: { userId: scene.graceId, name: 'Grace Hopper', role },
        });
      }
    });
  }

  private static keepsAnOwner(deployment: () => InviteDeployment): void {
    it('refuse to demote, remove or let leave the only owner', async () => {
      const scene = await DepartureScene.set(deployment());
      const url = `/api/workspaces/${scene.workspaceId}`;
      const browser = deployment().ada;

      await expect(scene.setRole(scene.adaId, 'member')).resolves.toMatchObject(
        lastOwner,
      );
      await expect(
        deployment().call({
          method: 'DELETE',
          url: `${url}/members/${scene.adaId}`,
          browser,
        }),
      ).resolves.toMatchObject(lastOwner);
      await expect(
        deployment().call({ method: 'POST', url: `${url}/leave`, browser }),
      ).resolves.toMatchObject(lastOwner);
      await expect(scene.members()).resolves.toHaveLength(2);
    });

    it('let an owner remove themselves once there is another owner', async () => {
      const scene = await DepartureScene.set(deployment());
      await scene.setRole(scene.graceId, 'owner');

      await expect(
        deployment().call({
          method: 'DELETE',
          url: `/api/workspaces/${scene.workspaceId}/members/${scene.adaId}`,
          browser: deployment().ada,
        }),
      ).resolves.toMatchObject({ statusCode: 204 });
    });
  }

  private static knowsMembers(deployment: () => InviteDeployment): void {
    it('answer WORKSPACE_MEMBER_NOT_FOUND for someone who isn’t in the workspace', async () => {
      const scene = await DepartureScene.set(deployment());
      const url = `/api/workspaces/${scene.workspaceId}/members`;
      const unknown = {
        statusCode: 404,
        body: { code: 'WORKSPACE_MEMBER_NOT_FOUND' },
      };

      for (const userId of [crypto.randomUUID(), 'nope']) {
        await expect(scene.setRole(userId, 'owner')).resolves.toMatchObject(
          unknown,
        );
        await expect(
          deployment().call({
            method: 'DELETE',
            url: `${url}/${userId}`,
            browser: deployment().ada,
          }),
        ).resolves.toMatchObject(unknown);
      }
    });
  }
}
