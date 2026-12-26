import { describe, expect, it, vi } from 'vitest';

import { ServedMemberships } from '#src/workspaces/__tests__/support/memberships/served-memberships.ts';
import { joinedWorkspaceSchema } from '#src/workspaces/contracts/workspace-invite.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** Making a workspace over the routes, which needs no database. */
export class MembershipCreationCases {
  static define(): void {
    MembershipCreationCases.createsAndSwitches();
    MembershipCreationCases.answersDespiteAFailedSwitch();
    MembershipCreationCases.refuses();
  }

  private static createsAndSwitches(): void {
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
    });
  }

  private static answersDespiteAFailedSwitch(): void {
    describe('POST /api/workspaces after the workspace is stored', () => {
      it.each(['switching', 'marking it used'] as const)(
        'answers 201 with the one new workspace when %s fails',
        async (failing) => {
          const served = await ServedMemberships.start();
          const { auth, workspaces } = served.accounts;
          if (failing === 'switching') {
            vi.spyOn(auth.identity, 'switchWorkspace').mockRejectedValueOnce(
              new Error('Session store went away'),
            );
          } else {
            vi.spyOn(workspaces, 'markUsed').mockRejectedValueOnce(
              new Error('Database went away'),
            );
          }

          await expect(
            served.send({
              method: 'POST',
              url: '/api/workspaces',
              cookie: served.member,
              body: { name: 'Staging' },
            }),
          ).resolves.toMatchObject({
            statusCode: 201,
            body: { switched: failing !== 'switching' },
          });
          const mine = await served.send({
            method: 'GET',
            url: '/api/workspaces/mine',
            cookie: served.member,
          });
          expect(mine.body).toMatchObject({
            workspaces: [{ id: foundingWorkspaceId }, { name: 'Staging' }],
          });
          await served.stop();
        },
      );
    });
  }

  private static refuses(): void {
    describe('POST /api/workspaces signed out', () => {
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
