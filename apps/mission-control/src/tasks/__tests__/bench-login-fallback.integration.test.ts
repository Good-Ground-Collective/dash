import { beforeEach, describe, expect, inject, it } from 'vitest';

import { CredentialsRevokedError } from '#src/agent-profiles/errors.ts';
import { RevocationBench } from '#src/tasks/__tests__/support/revocation/revocation-bench.ts';
import { RevocationRelease } from '#src/tasks/__tests__/support/revocation/revocation-release.ts';
import { RevocationWorld } from '#src/tasks/__tests__/support/revocation/revocation-world.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import { TaskNotClaimableError } from '#src/tasks/errors.ts';

const benchId = taskIds.deskBench;
const world = RevocationWorld.use('dash_test_bench_login_fallback');
const withoutDatabase = inject('databaseUrl') === null;

let bench: RevocationBench;
let adaTokenId: string;

beforeEach(async () => {
  if (!withoutDatabase) {
    adaTokenId = await world.store.claudeTokens.hold();
    bench = new RevocationBench({ world });
  }
});

/** What the desk bench is offered. */
class DeskOffers {
  static async taskIds(): Promise<string[]> {
    const { offers } = await bench.queue.offers({ benchId });
    return offers.map((offer) => offer.taskId);
  }
}

describe.skipIf(withoutDatabase)(
  'no work reaches a bench to run on another person’s login',
  () => {
    it('neither offers nor hands over the task of a member with no token, until they hold one', async () => {
      const task = await TaskQueueing.queue(world.store, {
        ownerUserId: taskIds.grace,
      });

      const before = await DeskOffers.taskIds();
      const chosen = await world.claim(task);
      await expect(
        bench.queue.claim({ benchId, taskId: task.id }),
      ).rejects.toThrow(TaskNotClaimableError);
      const graceTokenId = await world.store.claudeTokens.hold({
        ownerUserId: taskIds.grace,
      });
      const after = await DeskOffers.taskIds();
      const claimed = await world.claim(task);

      expect(before).toEqual([]);
      expect(chosen).toEqual({ kind: 'no_claude_token' });
      expect(after).toEqual([task.id]);
      expect(claimed).toMatchObject({
        kind: 'claimed',
        task: { claudeTokenId: graceTokenId },
      });
    });

    it('tells the holder of a run whose token was revoked, and serves it no other token', async () => {
      const run = await world.claimed();
      await world.store.claudeTokens.hold();
      const served = await RevocationRelease.credentialsOf(world, run);

      await world.triggers.tokens.remove({
        ownerUserId: taskIds.ada,
        id: adaTokenId,
      });
      const lease = await bench.renew(run);

      expect(served.claude.tokenId).toBe(adaTokenId);
      expect(lease).toMatchObject({ credentialsRevoked: true });
      await expect(RevocationRelease.credentialsOf(world, run)).rejects.toThrow(
        CredentialsRevokedError,
      );
    });
  },
);

describe.skipIf(withoutDatabase)('a Personal bench', () => {
  it('neither offers nor hands a colleague’s task to a Personal bench, only its pairer’s own', async () => {
    await world.store.claudeTokens.hold({ ownerUserId: taskIds.grace });
    const theirs = await TaskQueueing.queue(world.store, {
      ownerUserId: taskIds.grace,
    });
    const own = await TaskQueueing.queue(world.store);
    const shared = await DeskOffers.taskIds();

    await world.store.markPersonal(benchId);
    const personal = await DeskOffers.taskIds();
    const refused = await world.claim(theirs);
    await expect(
      bench.queue.claim({ benchId, taskId: theirs.id }),
    ).rejects.toThrow(TaskNotClaimableError);
    const claimed = await world.claim(own);

    expect(shared.toSorted()).toEqual([theirs.id, own.id].toSorted());
    expect(personal).toEqual([own.id]);
    expect(refused).toEqual({ kind: 'unavailable' });
    expect(claimed).toMatchObject({ kind: 'claimed' });
  });
});
