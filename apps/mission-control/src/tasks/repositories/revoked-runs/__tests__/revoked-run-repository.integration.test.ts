import { describe, expect, inject, it } from 'vitest';

import { ClaudeTokenNotFoundError } from '#src/agent-profiles/errors.ts';
import { Gate } from '#src/tasks/__tests__/support/revocation/gate.ts';
import { QueuedBehindRow } from '#src/tasks/__tests__/support/revocation/queued-behind-row.ts';
import { ReverseClaimedRuns } from '#src/tasks/__tests__/support/revocation/reverse-claimed-runs.ts';
import { RevocationWorld } from '#src/tasks/__tests__/support/revocation/revocation-world.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import type { Task } from '#src/tasks/contracts/task.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const mission = {
  objectiveId: 'I_epic',
  scopeKind: 'epic' as const,
  scopeId: '12',
  settings: {
    trustedLogins: ['octocat'],
    baseBranch: 'main',
    ticketsInFlight: 1,
    sandbox: 'container' as const,
  },
};

/** A queued chat or pinned mission whose last run was on the one token Ada had then, with a second token added since. */
class SecondRun {
  static async queued(world: RevocationWorld, kind: 'chat' | 'mission') {
    const removed = await world.store.claudeTokens.hold();
    const first = await world.claimed({
      kind: 'chat',
      mission: kind === 'mission' ? mission : undefined,
      claudeTokenPinId: kind === 'mission' ? removed : undefined,
    });
    await world.store.tasks.applyUpdate({
      workspaceId: foundingWorkspaceId,
      taskId: first.id,
      claimId: TaskQueueing.claimIdOf(first),
      state: 'resumable',
      now: new Date(),
    });
    await world.store.chatTasks.resume({
      workspaceId: foundingWorkspaceId,
      taskId: first.id,
    });
    const kept = await world.store.claudeTokens.hold();
    return { task: await world.stored(first), removed, kept };
  }

  /** Breaks the kept token, which a claim then passes over for the one being removed. */
  static async leaveOnlyTheRemoved(
    world: RevocationWorld,
    kept: string,
  ): Promise<void> {
    await world.store.claudeTokens.runReports.markBroken({
      claudeTokenId: kept,
      reason: 'Refused',
      at: new Date(),
      claimedAt: new Date(),
    });
  }
}

class Ada {
  static removes(world: RevocationWorld, id: string): Promise<void> {
    return world.triggers.tokens.remove({ ownerUserId: taskIds.ada, id });
  }
}

describe.skipIf(inject('databaseUrl') === null)(
  'removing a Claude token',
  () => {
    const world = RevocationWorld.use('dash_test_revoked_tokens');

    it('marks the held runs on it and leaves the rest, queued and resumable ones too', async () => {
      const removed = await world.store.claudeTokens.hold();
      const running = await world.claimed();
      const waiting = await world.claimed({ kind: 'chat' });
      await world.store.tasks.applyUpdate({
        workspaceId: foundingWorkspaceId,
        taskId: waiting.id,
        claimId: TaskQueueing.claimIdOf(waiting),
        state: 'waiting_on_you',
        now: new Date(),
      });
      const resumable = await world.claimed({
        kind: 'chat',
        benchId: taskIds.spareBench,
      });
      await world.store.tasks.applyUpdate({
        workspaceId: foundingWorkspaceId,
        taskId: resumable.id,
        claimId: TaskQueueing.claimIdOf(resumable),
        state: 'resumable',
        now: new Date(),
      });
      const queued = await TaskQueueing.queue(world.store);
      await world.store.claudeTokens.hold({ ownerUserId: taskIds.grace });
      const colleagues = await world.claimed({
        ownerUserId: taskIds.grace,
        benchId: taskIds.graceBench,
      });

      await Ada.removes(world, removed);

      for (const task of [running, waiting]) {
        await expect(world.stored(task)).resolves.toMatchObject({
          claudeTokenId: null,
          credentialsRevokedAt: expect.any(Date),
        });
      }
      for (const task of [resumable, queued, colleagues]) {
        await expect(world.stored(task)).resolves.toMatchObject({
          credentialsRevokedAt: null,
        });
      }
      expect(world.heard.changes.map(({ taskId }) => taskId).sort()).toEqual(
        [running.id, waiting.id].sort(),
      );
    });

    it('stops nothing for another person’s token id', async () => {
      const theirs = await world.store.claudeTokens.hold();
      const running = await world.claimed();

      await expect(
        world.triggers.tokens.remove({
          ownerUserId: taskIds.grace,
          id: theirs,
        }),
      ).rejects.toThrow(ClaudeTokenNotFoundError);

      await expect(world.stored(running)).resolves.toMatchObject({
        credentialsRevokedAt: null,
      });
    });
  },
);

describe.skipIf(inject('databaseUrl') === null)(
  'a claim holding its task as its Claude token is removed',
  () => {
    const world = RevocationWorld.use('dash_test_revoked_tokens');

    it.each(['chat', 'mission'] as const)(
      'waits for a claim of a %s last run on it, then marks that run',
      async (kind) => {
        const { task, removed, kept } = await SecondRun.queued(world, kind);
        await SecondRun.leaveOnlyTheRemoved(world, kept);
        const gate = new Gate();
        const claiming = world.claimPausedAt(task, 'before the tokens', () =>
          gate.pass(),
        );
        await gate.reached;

        const removing = Ada.removes(world, removed);
        await world.blocked();
        gate.open();

        await expect(claiming).resolves.toMatchObject({
          kind: 'claimed',
          task: { claudeTokenId: removed },
        });
        await removing;
        await expect(world.stored(task)).resolves.toMatchObject({
          state: 'running',
          claudeTokenId: null,
          credentialsRevokedAt: expect.any(Date),
        });
      },
    );

    it.each(['chat', 'mission'] as const)(
      'keeps a claim of a %s last run on it off the token while it goes',
      async (kind) => {
        const { task, removed, kept } = await SecondRun.queued(world, kind);
        const gate = new Gate();
        world.holdRevocations(() => gate.pass());
        const removing = Ada.removes(world, removed);
        await gate.reached;

        await expect(world.claim(task)).resolves.toEqual({
          kind: 'unavailable',
        });
        gate.open();
        await removing;

        await expect(world.claimedAgain(task)).resolves.toMatchObject({
          claudeTokenId: kept,
          claudeTokenPinId: null,
          credentialsRevokedAt: null,
        });
      },
    );
  },
);

describe.skipIf(inject('databaseUrl') === null)(
  'a claim of a queued task as a Claude token is removed',
  () => {
    const world = RevocationWorld.use('dash_test_revoked_tokens');

    it('marks a run whose claim put it on the token while the removal waited', async () => {
      const removed = await world.store.claudeTokens.hold();
      const task: Task = await TaskQueueing.queue(world.store);
      const gate = new Gate();
      const claiming = world.claimPausedAt(task, 'after the tokens', () =>
        gate.pass(),
      );
      await gate.reached;

      const removing = Ada.removes(world, removed);
      await world.blocked();
      gate.open();

      await expect(claiming).resolves.toMatchObject({
        kind: 'claimed',
        task: { claudeTokenId: removed },
      });
      await removing;
      await expect(world.stored(task)).resolves.toMatchObject({
        claudeTokenId: null,
        credentialsRevokedAt: expect.any(Date),
      });
    });

    it('gives a claim of an untouched task another token once the removal commits', async () => {
      const removed = await world.store.claudeTokens.hold();
      const kept = await world.store.claudeTokens.hold();
      const task = await TaskQueueing.queue(world.store);
      const gate = new Gate();
      world.holdRevocations(() => gate.pass());
      const removing = Ada.removes(world, removed);
      await gate.reached;

      const claiming = world.claim(task);
      await world.blocked();
      gate.open();

      await removing;
      await expect(claiming).resolves.toMatchObject({
        kind: 'claimed',
        task: { claudeTokenId: kept, credentialsRevokedAt: null },
      });
    });
  },
);

describe.skipIf(inject('databaseUrl') === null)(
  'two revocations over the same runs at once',
  () => {
    const world = RevocationWorld.use('dash_test_revoked_lock_order');

    const expectMarked = async (runs: readonly Task[]) => {
      for (const run of runs) {
        await expect(world.stored(run)).resolves.toMatchObject({
          credentialsRevokedAt: expect.any(Date),
        });
      }
    };

    it('do not deadlock when an unlink meets a token removal', async () => {
      const removed = await world.store.claudeTokens.hold();
      await world.triggers.linkGithub(taskIds.ada);
      const runs = await ReverseClaimedRuns.claimed(world);

      const outcomes = await QueuedBehindRow.outcomes(
        world,
        runs[1],
        () =>
          world.triggers.tokens.remove({
            ownerUserId: taskIds.ada,
            id: removed,
          }),
        () => world.triggers.unlinking.unlink({ userId: taskIds.ada }),
      );

      expect(outcomes).toEqual(['done', 'done']);
      await expectMarked(runs);
    });

    it('do not deadlock when an App disconnect meets an unlending', async () => {
      const agentId = await world.store.claudeTokens.addAgent();
      await world.store.claudeTokens.lend({ agentId });
      await world.triggers.connectApp(agentId);
      const runs = await ReverseClaimedRuns.claimed(world, { agentId });

      const outcomes = await QueuedBehindRow.outcomes(
        world,
        runs[1],
        () =>
          world.triggers.loans.replace({
            workspaceId: foundingWorkspaceId,
            agentProfileId: agentId,
            lenderUserId: taskIds.ada,
            loans: [],
          }),
        async () => {
          await world.triggers.agents.disconnectGithubApp({
            workspaceId: foundingWorkspaceId,
            id: agentId,
          });
        },
      );

      expect(outcomes).toEqual(['done', 'done']);
      await expectMarked(runs);
    });
  },
);
