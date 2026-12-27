import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, inject, it } from 'vitest';

import { claudeTokenTable } from '#src/agent-profiles/repositories/claude-tokens/claude-tokens-table.ts';
import { RevocationBench } from '#src/tasks/__tests__/support/revocation/revocation-bench.ts';
import { RevocationWorld } from '#src/tasks/__tests__/support/revocation/revocation-world.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskLeaseLostError } from '#src/tasks/errors.ts';

describe.skipIf(inject('databaseUrl') === null)(
  'what a bench whose run’s Claude token was removed hears',
  () => {
    const world = RevocationWorld.use('dash_test_revoked_runs');
    let bench: RevocationBench;

    beforeEach(async () => {
      bench = await RevocationBench.holdingOneToken(world);
    });

    it('tells its bench on renewal and never extends the lease', async () => {
      const task = await bench.revoked('chat');

      await expect(bench.renew(task)).resolves.toEqual({
        leaseExpiresAt: task.leaseExpiresAt,
        cancelRequested: false,
        credentialsRevoked: true,
      });
      await expect(world.stored(task)).resolves.toMatchObject({
        leaseExpiresAt: task.leaseExpiresAt,
      });
    });

    it('takes the run from a bench that goes on renewing, within one lease', async () => {
      const task = await bench.revoked('mission');
      await bench.renew(task);

      await bench.sweep();

      await expect(bench.renew(task)).rejects.toThrow(TaskLeaseLostError);
      await expect(world.stored(task)).resolves.toMatchObject({
        state: 'queued',
        claimId: null,
      });
      await expect(world.claimedAgain(task)).resolves.toMatchObject(
        bench.claimedOnKept(),
      );
    });

    it('answers the bench that reports a chat resumable, and gives up its claim', async () => {
      const task = await bench.revoked('chat');

      await expect(bench.resumable(task)).resolves.toMatchObject({
        credentialsRevoked: true,
      });

      await expect(world.stored(task)).resolves.toMatchObject({
        state: 'resumable',
        claimId: null,
        sessionId: 'session-1',
        failureReason: 'credentials_revoked',
      });
      await expect(bench.renew(task)).rejects.toThrow(TaskLeaseLostError);
    });
  },
);

describe.skipIf(inject('databaseUrl') === null)(
  'a chat or mission whose Claude token was removed',
  () => {
    const world = RevocationWorld.use('dash_test_revoked_runs');
    let bench: RevocationBench;

    beforeEach(async () => {
      bench = await RevocationBench.holdingOneToken(world);
    });

    it('queues a chat with a message waiting at once, and announces it queued', async () => {
      const task = await bench.revoked('chat');
      await world.store.chatMessages.recordMessage({
        taskId: task.id,
        authorUserId: taskIds.ada,
        text: 'Carry on.',
        now: new Date(),
        sendNow: false,
        imageIds: [],
      });

      await bench.finish(task, { outcome: 'cancelled' });

      expect(world.heard.changes.at(-1)).toMatchObject({
        taskId: task.id,
        state: 'queued',
      });
      await expect(world.claimedAgain(task)).resolves.toMatchObject(
        bench.claimedOnKept(),
      );
    });

    it('queues a mission again, and finds no claim on a repeated finish', async () => {
      const task = await bench.revoked('mission');

      await expect(
        bench.finish(task, { outcome: 'cancelled' }),
      ).resolves.toMatchObject({ state: 'queued' });

      await expect(
        bench.finish(task, { outcome: 'cancelled' }),
      ).rejects.toThrow(TaskLeaseLostError);
      await expect(world.claimedAgain(task)).resolves.toMatchObject(
        bench.claimedOnKept(),
      );
    });
  },
);

describe.skipIf(inject('databaseUrl') === null)(
  'the sweep over a run whose Claude token was removed',
  () => {
    const world = RevocationWorld.use('dash_test_revoked_runs');
    let bench: RevocationBench;

    beforeEach(async () => {
      bench = await RevocationBench.holdingOneToken(world);
    });

    it('fails a lapsed research task as credentials_revoked', async () => {
      const task = await bench.revoked('research');

      await expect(bench.sweep()).resolves.toBe(1);

      await expect(world.stored(task)).resolves.toMatchObject({
        state: 'failed',
        failureReason: 'credentials_revoked',
      });
    });

    it.each(['silence_limit', 'time_limit'] as const)(
      'leaves a marked chat past its %s with its bench until the lease lapses',
      async () => {
        const task = await bench.revoked('chat');
        await world.store.database.orm.execute(
          `update task set started_at = now() - interval '30 days', last_progress_at = now() - interval '30 days' where id = '${task.id}'`,
        );

        await bench.sweep('now');
        await expect(world.stored(task)).resolves.toMatchObject({
          state: 'running',
        });

        await bench.sweep();
        await expect(world.stored(task)).resolves.toMatchObject({
          state: 'resumable',
        });
      },
    );
  },
);

describe.skipIf(inject('databaseUrl') === null)(
  'a marked run reporting a refused Claude token',
  () => {
    const world = RevocationWorld.use('dash_test_revoked_runs');

    it('never marks a token broken for a run it was revoked from', async () => {
      const agentId = await world.store.claudeTokens.addAgent();
      const taken = await world.store.claudeTokens.lend({ agentId });
      const task = await world.claimed({ agentId, kind: 'research' });
      await world.triggers.agents.disconnectGithubApp({
        workspaceId: task.workspaceId,
        id: agentId,
      });
      await world.stop.revokeAgentGithub({ agentProfileId: agentId });

      const bench = new RevocationBench({ world });
      await bench.finish(
        { ...task, benchId: taskIds.deskBench },
        {
          outcome: 'failed',
          failure: { code: 'claude_auth_failed', message: 'Refused.' },
        },
      );

      const [token] = await world.store.database.orm
        .select({ brokenAt: claudeTokenTable.brokenAt })
        .from(claudeTokenTable)
        .where(eq(claudeTokenTable.id, taken));
      expect(token?.brokenAt).toBeNull();
    });
  },
);
