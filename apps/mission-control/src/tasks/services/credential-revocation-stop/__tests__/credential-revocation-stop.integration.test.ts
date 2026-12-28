import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, inject, it } from 'vitest';

import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import { Gate } from '#src/tasks/__tests__/support/revocation/gate.ts';
import { RevocationRelease } from '#src/tasks/__tests__/support/revocation/revocation-release.ts';
import { RevocationRollbackCases } from '#src/tasks/__tests__/support/revocation/revocation-rollback-cases.ts';
import { RevocationWorld } from '#src/tasks/__tests__/support/revocation/revocation-world.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { workspaceMemberTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

const marked = { credentialsRevokedAt: expect.any(Date) };
const unmarked = { credentialsRevokedAt: null };

/** Ada's personal work and an agent's run that Ada started, with an account linked and an App connected. */
class LinkedWork {
  static async set(world: RevocationWorld) {
    await world.store.claudeTokens.holdOwnTokens();
    const agentId = await world.store.claudeTokens.addAgent();
    await world.store.claudeTokens.lend({ agentId });
    await world.triggers.connectApp(agentId);
    await world.triggers.linkGithub(taskIds.ada);
    return { agentId };
  }
}

describe.skipIf(inject('databaseUrl') === null)(
  'unlinking a GitHub account',
  () => {
    const world = RevocationWorld.use('dash_test_revoked_link');
    let agentId: string;

    beforeEach(async () => {
      ({ agentId } = await LinkedWork.set(world));
    });

    const unlink = () =>
      world.triggers.unlinking.unlink({ userId: taskIds.ada });

    it('marks only the person’s own held runs with no agent', async () => {
      const personal = await world.claimed();
      const agents = await world.claimed({
        agentId,
        benchId: taskIds.spareBench,
      });
      const colleagues = await world.claimed({
        ownerUserId: taskIds.grace,
        benchId: taskIds.graceBench,
      });

      await unlink();

      await expect(world.stored(personal)).resolves.toMatchObject(marked);
      await expect(world.stored(agents)).resolves.toMatchObject(unmarked);
      await expect(world.stored(colleagues)).resolves.toMatchObject(unmarked);
      await expect(
        world.triggers.github.linkedAccount({ userId: taskIds.ada }),
      ).resolves.toBeNull();
    });

    it('marks the person’s personal runs in another workspace too', async () => {
      const { system } = world.store.database;
      await system.insert(workspaceMemberTable).values({
        workspaceId: taskIds.otherWorkspace,
        userId: taskIds.ada,
        role: 'member',
      });
      await system
        .update(serviceProfileTable)
        .set({ workspaceId: taskIds.otherWorkspace })
        .where(eq(serviceProfileTable.principalId, taskIds.spareBench));
      const elsewhere = await world.claimed({
        workspaceId: taskIds.otherWorkspace,
        benchId: taskIds.spareBench,
      });

      await unlink();

      await expect(world.stored(elsewhere)).resolves.toMatchObject(marked);
    });
  },
);

describe.skipIf(inject('databaseUrl') === null)(
  'a run claimed around an unlink',
  () => {
    const world = RevocationWorld.use('dash_test_revoked_link');

    beforeEach(async () => {
      await LinkedWork.set(world);
    });

    const unlink = () =>
      world.triggers.unlinking.unlink({ userId: taskIds.ada });

    it('marks nothing when nothing was linked', async () => {
      await unlink();
      const personal = await world.claimed();

      await unlink();

      await expect(world.stored(personal)).resolves.toMatchObject(unmarked);
    });

    it('marks a run claimed while the unlink was not yet committed', async () => {
      const task = await TaskQueueing.queue(world.store);
      const gate = new Gate();
      world.holdRevocations(() => gate.pass());
      const unlinking = unlink();
      await gate.reached;

      await world.claimedAgain(task);
      gate.open();
      await unlinking;

      await expect(world.stored(task)).resolves.toMatchObject(marked);
    });

    it('serves no GitHub token to a run whose claim committed only after the whole unlink', async () => {
      await world.triggers.linkLastingGithub(taskIds.ada);
      const linked = await world.claimed({ benchId: taskIds.spareBench });
      await expect(
        RevocationRelease.credentialsOf(world, linked),
      ).resolves.toMatchObject({ github: { token: expect.any(String) } });
      const task = await TaskQueueing.queue(world.store);
      const gate = new Gate();
      const claiming = world.claimPausedAt(task, 'after the tokens', () =>
        gate.pass(),
      );
      await gate.reached;

      await unlink();
      gate.open();
      await claiming;
      const run = await world.stored(task);

      expect(run).toMatchObject(unmarked);
      await expect(
        RevocationRelease.credentialsOf(world, run),
      ).resolves.toMatchObject({ work: 'personal', github: null });
    });

    it('leaves a run claimed afterwards unmarked, with no account to reach', async () => {
      await unlink();

      const task = await world.claimed();

      await expect(world.stored(task)).resolves.toMatchObject(unmarked);
      await expect(
        world.triggers.github.userGrant({ userId: taskIds.ada }),
      ).resolves.toBeNull();
    });
  },
);

describe.skipIf(inject('databaseUrl') === null)(
  'a GitHub refresh under way at an unlink',
  () => {
    const world = RevocationWorld.use('dash_test_revoked_link');

    beforeEach(async () => {
      await LinkedWork.set(world);
    });

    const unlink = () =>
      world.triggers.unlinking.unlink({ userId: taskIds.ada });

    it('is not undone by a refresh that was under way, which answers nothing', async () => {
      await world.triggers.github.unlink({ userId: taskIds.ada });
      const past = new Date(Date.now() - 1000).toISOString();
      const later = new Date(Date.now() + 60 * 60_000).toISOString();
      world.triggers.flow.grant = {
        accessToken: 'access-old',
        accessTokenExpiresAt: past,
        refreshToken: 'refresh-old',
        refreshTokenExpiresAt: later,
      };
      await world.triggers.linkGithub(taskIds.ada);
      const gate = new Gate();
      world.triggers.flow.refreshGrant = async () => {
        await gate.pass();
        return {
          accessToken: 'access-new',
          accessTokenExpiresAt: later,
          refreshToken: 'refresh-new',
          refreshTokenExpiresAt: later,
        };
      };
      const refreshing = world.triggers.github.userGrant({
        userId: taskIds.ada,
      });
      await gate.reached;

      await unlink();
      const askedAfter = world.triggers.github.userGrant({
        userId: taskIds.ada,
      });
      await expect(askedAfter).resolves.toBeNull();
      gate.open();

      await expect(refreshing).resolves.toBeNull();
      await expect(
        world.triggers.github.linkedAccount({ userId: taskIds.ada }),
      ).resolves.toBeNull();
    });
  },
);

describe.skipIf(inject('databaseUrl') === null)(
  'disconnecting an agent’s GitHub App',
  () => {
    const world = RevocationWorld.use('dash_test_revoked_app');
    let agentId: string;

    beforeEach(async () => {
      ({ agentId } = await LinkedWork.set(world));
    });

    const disconnect = () =>
      world.triggers.agents.disconnectGithubApp({
        workspaceId: foundingWorkspaceId,
        id: agentId,
      });

    it('marks that agent’s held runs and no personal one', async () => {
      const agents = await world.claimed({ agentId });
      const personal = await world.claimed({ benchId: taskIds.spareBench });

      await disconnect();

      await expect(world.stored(agents)).resolves.toMatchObject(marked);
      await expect(world.stored(personal)).resolves.toMatchObject(unmarked);
    });

    it('marks a run claimed while the disconnect was not yet committed', async () => {
      const task = await TaskQueueing.queue(world.store, { agentId });
      const gate = new Gate();
      world.holdRevocations(() => gate.pass());
      const disconnecting = disconnect();
      await gate.reached;

      await world.claimedAgain(task);
      gate.open();
      await disconnecting;

      await expect(world.stored(task)).resolves.toMatchObject(marked);
    });

    it('serves no GitHub token to a run whose claim committed only after the whole disconnect', async () => {
      const connected = await world.claimed({
        agentId,
        benchId: taskIds.spareBench,
      });
      await expect(
        RevocationRelease.credentialsOf(world, connected),
      ).resolves.toMatchObject({ github: { token: expect.any(String) } });
      const task = await TaskQueueing.queue(world.store, { agentId });
      const gate = new Gate();
      const claiming = world.claimPausedAt(task, 'after the tokens', () =>
        gate.pass(),
      );
      await gate.reached;

      await disconnect();
      gate.open();
      await claiming;
      const run = await world.stored(task);

      expect(run).toMatchObject(unmarked);
      await expect(
        RevocationRelease.credentialsOf(world, run),
      ).resolves.toMatchObject({ work: 'agent', github: null });
    });

    it('marks nothing when no App was connected, nor a run claimed afterwards', async () => {
      await disconnect();
      const before = await world.claimed({ agentId });

      await disconnect();

      await expect(world.stored(before)).resolves.toMatchObject(unmarked);
    });
  },
);

RevocationRollbackCases.define();
