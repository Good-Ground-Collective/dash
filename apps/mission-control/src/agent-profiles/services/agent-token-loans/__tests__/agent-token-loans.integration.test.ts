import { describe, expect, inject, it } from 'vitest';

import { Gate } from '#src/tasks/__tests__/support/revocation/gate.ts';
import { RevocationWorld } from '#src/tasks/__tests__/support/revocation/revocation-world.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** An agent Ada lends two tokens, of which a run pins `taken`. */
class TwoLoans {
  static async lent(world: RevocationWorld) {
    const agentId = await world.store.claudeTokens.addAgent();
    const taken = await world.store.claudeTokens.lend({ agentId });
    const kept = await world.store.claudeTokens.lend({ agentId });
    const unlend = () =>
      world.triggers.loans.replace({
        workspaceId: foundingWorkspaceId,
        lenderUserId: taskIds.ada,
        agentProfileId: agentId,
        loans: [{ claudeTokenId: kept, pinned: false }],
      });
    const on = (claudeTokenId: string) => ({
      agentId,
      claudeTokenPinId: claudeTokenId,
    });
    return { agentId, taken, kept, unlend, on };
  }
}

describe.skipIf(inject('databaseUrl') === null)(
  'unlending a Claude token',
  () => {
    const world = RevocationWorld.use('dash_test_revoked_loans');

    it('marks the agent’s held runs on the tokens taken back, and no other', async () => {
      const { taken, kept, unlend, on } = await TwoLoans.lent(world);
      const stopped = await world.claimed(on(taken));
      const onKept = await world.claimed({
        ...on(kept),
        benchId: taskIds.spareBench,
      });
      const otherAgent = await world.store.claudeTokens.addAgent();
      await world.store.claudeTokens.lend({ agentId: otherAgent });
      const elsewhere = await world.claimed({
        agentId: otherAgent,
        benchId: taskIds.graceBench,
        ownerUserId: taskIds.ada,
      });

      await unlend();

      await expect(world.stored(stopped)).resolves.toMatchObject({
        claudeTokenId: taken,
        credentialsRevokedAt: expect.any(Date),
      });
      await expect(world.stored(onKept)).resolves.toMatchObject({
        claudeTokenId: kept,
        credentialsRevokedAt: null,
      });
      await expect(world.stored(elsewhere)).resolves.toMatchObject({
        credentialsRevokedAt: null,
      });
    });
  },
);

describe.skipIf(inject('databaseUrl') === null)(
  'claiming while a Claude token is unlent',
  () => {
    const world = RevocationWorld.use('dash_test_revoked_loans');

    it('waits for a claim that is taking the token, then marks that run', async () => {
      const { taken, unlend, on } = await TwoLoans.lent(world);
      const task = await TaskQueueing.queue(world.store, on(taken));
      const gate = new Gate();
      const claiming = world.claimPausedAt(task, 'after the tokens', () =>
        gate.pass(),
      );
      await gate.reached;

      const unlending = unlend();
      await world.blocked();
      gate.open();

      await expect(claiming).resolves.toMatchObject({
        kind: 'claimed',
        task: { claudeTokenId: taken },
      });
      await unlending;
      await expect(world.stored(task)).resolves.toMatchObject({
        credentialsRevokedAt: expect.any(Date),
      });
    });

    it('gives a claim made meanwhile a token still lent', async () => {
      const { taken, kept, unlend, on } = await TwoLoans.lent(world);
      const task = await TaskQueueing.queue(world.store, on(taken));
      const gate = new Gate();
      world.holdRevocations(() => gate.pass());
      const unlending = unlend();
      await gate.reached;

      const claiming = world.claim(task);
      await world.blocked();
      gate.open();

      await unlending;
      await expect(claiming).resolves.toMatchObject({
        kind: 'claimed',
        task: { claudeTokenId: kept, credentialsRevokedAt: null },
      });
    });
  },
);
