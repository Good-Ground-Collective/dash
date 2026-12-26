import { describe, expect, it } from 'vitest';

import { ServedMemberships } from '#src/workspaces/__tests__/support/memberships/served-memberships.ts';
import { joinedWorkspaceSchema } from '#src/workspaces/contracts/workspace-invite.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const notFound = {
  statusCode: 404,
  body: { code: 'WORKSPACE_NOT_FOUND' },
};
const unknownWorkspaceId = '00000000-0000-4000-8000-0000000000ff';

/** Every route that names a workspace, as a request to it for `id`. */
const workspaceRoutes = [
  ['PATCH', '', { name: 'Taken over' }],
  ['DELETE', '', undefined],
  ['GET', '/members', undefined],
  ['PATCH', `/members/${unknownWorkspaceId}`, { role: 'owner' }],
  ['DELETE', `/members/${unknownWorkspaceId}`, undefined],
  ['POST', '/leave', undefined],
] as const;

/** Who the membership routes refuse, which needs no database to decide. */
export class MembershipRefusalCases {
  static define(): void {
    describe.each(workspaceRoutes)(
      '%s /api/workspaces/:id%s',
      (method, path, body) => {
        const request = (id: string) => ({
          method,
          url: `/api/workspaces/${id}${path}`,
          ...(body !== undefined && { body }),
        });

        it('answers a person who isn’t in the workspace as it answers for one that doesn’t exist', async () => {
          const served = await ServedMemberships.start();
          const cookie = served.outsider;

          for (const id of [foundingWorkspaceId, unknownWorkspaceId, 'nope']) {
            await expect(
              served.send({ ...request(id), cookie }),
            ).resolves.toMatchObject(notFound);
          }
          await served.stop();
        });

        it('answers 401 signed out and to an API key', async () => {
          const served = await ServedMemberships.start();
          const signedOut = {
            statusCode: 401,
            body: { code: 'WORKSPACE_SIGN_IN_REQUIRED' },
          };

          await expect(
            served.send(request(foundingWorkspaceId)),
          ).resolves.toMatchObject(signedOut);
          await expect(
            served.send({
              ...request(foundingWorkspaceId),
              apiKey: served.apiKey,
            }),
          ).resolves.toMatchObject(signedOut);
          await served.stop();
        });
      },
    );

    MembershipRefusalCases.defineMemberRefusals();
    MembershipRefusalCases.defineCreation();
  }

  private static defineMemberRefusals(): void {
    describe('the permissions of the membership routes', () => {
      it.each(
        workspaceRoutes.filter(([method]) => method !== 'GET').slice(0, -1),
      )(
        'refuses a member %s /api/workspaces/:id%s',
        async (method, path, body) => {
          const served = await ServedMemberships.start();

          await expect(
            served.send({
              method,
              url: `/api/workspaces/${foundingWorkspaceId}${path}`,
              cookie: served.member,
              ...(body !== undefined && { body }),
            }),
          ).resolves.toMatchObject({
            statusCode: 403,
            body: { code: 'WORKSPACE_PERMISSION_DENIED' },
          });
          await served.stop();
        },
      );

      it('refuses an owner who signed in too long ago to delete the workspace', async () => {
        const served = await ServedMemberships.start();
        served.accounts.ageSessions({ minutes: 16 });

        await expect(
          served.send({
            method: 'DELETE',
            url: `/api/workspaces/${foundingWorkspaceId}`,
            cookie: served.owner,
          }),
        ).resolves.toMatchObject({
          statusCode: 403,
          body: { code: 'SESSION_NOT_FRESH' },
        });
        await served.stop();
      });
    });
  }

  private static defineCreation(): void {
    describe('POST /api/workspaces', () => {
      it('creates a workspace under the trimmed name, owned by the caller, and switches to it', async () => {
        const served = await ServedMemberships.start();

        const answer = await served.send({
          method: 'POST',
          url: '/api/workspaces',
          cookie: served.member,
          body: { name: '  Staging  ' },
        });

        expect(answer).toMatchObject({
          statusCode: 201,
          body: { switched: true },
        });
        const mine = await served.send({
          method: 'GET',
          url: '/api/workspaces/mine',
          cookie: served.member,
        });
        expect(mine.body).toMatchObject({
          activeWorkspaceId: joinedWorkspaceSchema.parse(answer.body)
            .workspaceId,
          workspaces: [
            { id: foundingWorkspaceId, role: 'member' },
            { name: 'Staging', role: 'owner' },
          ],
        });
        await served.stop();
      });

      it.each(['   ', 'x'.repeat(201)])('refuses the name %j', async (name) => {
        const served = await ServedMemberships.start();

        await expect(
          served.send({
            method: 'POST',
            url: '/api/workspaces',
            cookie: served.member,
            body: { name },
          }),
        ).resolves.toMatchObject({ statusCode: 400 });
        await served.stop();
      });

      it('answers 401 signed out', async () => {
        const served = await ServedMemberships.start();

        await expect(
          served.send({
            method: 'POST',
            url: '/api/workspaces',
            body: { name: 'Staging' },
          }),
        ).resolves.toMatchObject({
          statusCode: 401,
          body: { code: 'WORKSPACE_SIGN_IN_REQUIRED' },
        });
        await served.stop();
      });
    });
  }
}
