import { afterEach, beforeEach, describe, expect, inject, it } from 'vitest';

import { RefusedDeletes } from '#src/tasks/__tests__/support/revocation/refused-deletes.ts';
import { RevocationWorld } from '#src/tasks/__tests__/support/revocation/revocation-world.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import type { Task } from '#src/tasks/contracts/task.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** Postgres turning down the commit, which Drizzle wraps. */
const refused = { cause: { message: 'delete refused' } };

/** Each of the four revocations leaves no run marked when its delete does not commit. */
export class RevocationRollbackCases {
  static define(): void {
    RevocationRollbackCases.ofTokens();
    RevocationRollbackCases.ofGithub();
  }

  private static ofTokens(): void {
    describe.skipIf(inject('databaseUrl') === null)(
      'a removal or unlending whose delete fails',
      () => {
        const world = RevocationWorld.use('dash_test_revoked_rollback');
        let allow: (() => Promise<void>) | undefined;
        let tokenId: string;
        let agentId: string;

        beforeEach(async () => {
          agentId = await world.store.claudeTokens.addAgent();
          tokenId = await world.store.claudeTokens.lend({ agentId });
        });

        afterEach(async () => {
          await allow?.();
        });

        const expectUnmarked = async (run: Task) => {
          await expect(world.stored(run)).resolves.toMatchObject({
            claudeTokenId: tokenId,
            credentialsRevokedAt: null,
          });
          expect(world.heard.changes).toEqual([]);
        };

        it('marks no run of a token that was not removed', async () => {
          const run = await world.claimed();
          allow = await RefusedDeletes.on(world, 'claude_token');

          await expect(
            world.triggers.tokens.remove({
              ownerUserId: taskIds.ada,
              id: tokenId,
            }),
          ).rejects.toMatchObject(refused);

          await expectUnmarked(run);
        });

        it('marks no run of a loan that was not taken back', async () => {
          const run = await world.claimed({ agentId });
          allow = await RefusedDeletes.on(world, 'claude_token_loan');

          await expect(
            world.triggers.loans.replace({
              workspaceId: foundingWorkspaceId,
              agentProfileId: agentId,
              lenderUserId: taskIds.ada,
              loans: [],
            }),
          ).rejects.toMatchObject(refused);

          await expectUnmarked(run);
        });
      },
    );
  }

  private static ofGithub(): void {
    describe.skipIf(inject('databaseUrl') === null)(
      'an unlink or disconnect whose delete fails',
      () => {
        const world = RevocationWorld.use('dash_test_revoked_rollback');
        let allow: (() => Promise<void>) | undefined;
        let agentId: string;

        beforeEach(async () => {
          agentId = await world.store.claudeTokens.addAgent();
          await world.store.claudeTokens.lend({ agentId });
          await world.triggers.connectApp(agentId);
          await world.triggers.linkGithub(taskIds.ada);
        });

        afterEach(async () => {
          await allow?.();
        });

        const expectUnmarked = async (run: Task) => {
          await expect(world.stored(run)).resolves.toMatchObject({
            credentialsRevokedAt: null,
          });
          expect(world.heard.changes).toEqual([]);
        };

        it('marks no run of an account that was not unlinked', async () => {
          const run = await world.claimed();
          allow = await RefusedDeletes.on(world, 'linked_account');

          await expect(
            world.triggers.unlinking.unlink({ userId: taskIds.ada }),
          ).rejects.toMatchObject(refused);

          await expectUnmarked(run);
          await expect(
            world.triggers.github.linkedAccount({ userId: taskIds.ada }),
          ).resolves.not.toBeNull();
        });

        it('marks no run of an App that was not disconnected', async () => {
          const run = await world.claimed({ agentId });
          allow = await RefusedDeletes.on(world, 'agent_github_app');

          await expect(
            world.triggers.agents.disconnectGithubApp({
              workspaceId: foundingWorkspaceId,
              id: agentId,
            }),
          ).rejects.toMatchObject(refused);

          await expectUnmarked(run);
          await expect(
            world.triggers.apps.find({
              workspaceId: foundingWorkspaceId,
              agentProfileId: agentId,
            }),
          ).resolves.not.toBeNull();
        });
      },
    );
  }
}
