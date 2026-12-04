import { DBOS } from '@dbos-inc/dbos-sdk';
import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest';

import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { DbosWorkflowRuntime } from '#src/platform/services/workflows/workflow-runtime.ts';
import { InMemoryReviewPickTriggers } from '#src/review-picks/__tests__/support/in-memory-review-pick-triggers.ts';
import { BudgetedPickingRig } from '#src/review-picks/__tests__/support/budgeted-picking-rig.ts';
import { ReviewPickRuntime } from '#src/review-picks/__tests__/support/review-pick-runtime.ts';
import { RoutedReviewPicking } from '#src/review-picks/__tests__/support/routed-review-picking.ts';
import { ScriptedReviewPicking } from '#src/review-picks/__tests__/support/scripted-review-picking.ts';
import { reviewPicksReadyEventSchema } from '#src/review-picks/contracts/review-picks-live-events.ts';
import { ReviewPickWorkflowsNotRegisteredError } from '#src/review-picks/errors.ts';
import { ReviewPickRequests } from '#src/review-picks/services/review-pick-requests/review-pick-requests.ts';
import { DbosReviewPickWorkflows } from '#src/review-picks/services/review-pick-workflows/review-pick-workflows.ts';

const databaseUrl = inject('databaseUrl');
const adaId = '00000000-0000-4000-8000-00000000000a';
const graceId = '00000000-0000-4000-8000-00000000000b';
const settle = { timeout: 15_000, interval: 100 };

const picking = new ScriptedReviewPicking();
const budgeted = new BudgetedPickingRig();
const liveEvents = new InProcessLiveEvents();
const heard = ReviewPickRuntime.readyEvents(liveEvents);
const workflows = new DbosReviewPickWorkflows({
  picking: new RoutedReviewPicking({
    prefix: 'PR_budget',
    chosen: budgeted.picking,
    otherwise: picking,
  }),
  liveEvents,
});
const requests = new ReviewPickRequests({
  triggers: new InMemoryReviewPickTriggers(),
  workflows,
});
let runtime: DbosWorkflowRuntime | undefined;
type StartsFirstRuns = (nodeId: string) => Promise<void>;
let startsFirstRuns: StartsFirstRuns | undefined;

class Judgments {
  static empty() {
    return { status: 'empty', headSha: 'abc123', truncated: false } as const;
  }

  static judgedOf(nodeId: string) {
    return picking.judged.filter((call) => call.nodeId === nodeId);
  }

  static eventsOf(nodeId: string) {
    return heard.filter(
      ({ data }) =>
        reviewPicksReadyEventSchema.safeParse(data).data?.pullRequestNodeId ===
        nodeId,
    );
  }
}

describe('DbosReviewPickWorkflows before registration', () => {
  it('refuses to activate, start a first run or rerun', async () => {
    const unregistered = new DbosReviewPickWorkflows({
      picking: null,
      liveEvents,
    });

    await expect(unregistered.activate()).rejects.toThrow(
      ReviewPickWorkflowsNotRegisteredError,
    );
    await expect(
      unregistered.first({ userId: adaId, nodeIds: ['PR_1'] }),
    ).rejects.toThrow(ReviewPickWorkflowsNotRegisteredError);
    await expect(
      unregistered.rerun({ userId: adaId, nodeId: 'PR_1', headSha: 'abc123' }),
    ).rejects.toThrow(ReviewPickWorkflowsNotRegisteredError);
  });
});

beforeAll(async () => {
  if (databaseUrl === null) {
    return;
  }
  startsFirstRuns = DBOS.registerWorkflow(
    (nodeId: string) => workflows.first({ userId: adaId, nodeIds: [nodeId] }),
    { name: 'startsFirstReviewPickRuns' },
  );
  runtime = await ReviewPickRuntime.launch({
    serverUrl: databaseUrl,
    name: 'dash_test_review_pick_workflows',
    workflows,
  });
});

afterAll(async () => {
  picking.release();
  await runtime?.shutdown();
});

describe.skipIf(databaseUrl === null)('review pick runs on DBOS', () => {
  it('runs once for a first request and tells the person how it ended', async () => {
    picking.answer(Judgments.empty());

    await requests.seen({ userId: adaId, pullRequestNodeIds: ['PR_first'] });
    await ReviewPickRuntime.settled('PR_first');

    expect(Judgments.judgedOf('PR_first')).toHaveLength(1);
    expect(
      picking.settled.filter(({ nodeId }) => nodeId === 'PR_first'),
    ).toHaveLength(1);
    expect(Judgments.eventsOf('PR_first')).toEqual([
      {
        type: 'review-picks.ready',
        audience: { kind: 'person', userId: adaId },
        data: { pullRequestNodeId: 'PR_first', outcome: 'empty' },
      },
    ]);
  });

  it('starts nothing for the same person and pull request seen again, and a run of its own for another person', async () => {
    picking.answer(Judgments.empty()).answer(Judgments.empty());
    await requests.seen({ userId: adaId, pullRequestNodeIds: ['PR_again'] });
    await ReviewPickRuntime.settled('PR_again');

    await requests.seen({ userId: adaId, pullRequestNodeIds: ['PR_again'] });
    await requests.seen({ userId: graceId, pullRequestNodeIds: ['PR_again'] });
    await ReviewPickRuntime.settled('PR_again');

    expect(await ReviewPickRuntime.runsOf('PR_again')).toHaveLength(2);
    expect(Judgments.judgedOf('PR_again').map(({ userId }) => userId)).toEqual([
      adaId,
      graceId,
    ]);
  });

  it('runs the same first workflow only once however often it is started', async () => {
    picking.answer(Judgments.empty());

    await workflows.first({ userId: adaId, nodeIds: ['PR_replayed'] });
    await workflows.first({ userId: adaId, nodeIds: ['PR_replayed'] });
    await ReviewPickRuntime.settled('PR_replayed');

    expect(await ReviewPickRuntime.runsOf('PR_replayed')).toHaveLength(1);
    expect(Judgments.judgedOf('PR_replayed')).toHaveLength(1);
  });
});

describe.skipIf(databaseUrl === null)(
  'review pick runs replayed on DBOS',
  () => {
    it('does not judge again when settling is replayed, and settles with the moment it judged at', async () => {
      picking.answer(Judgments.empty());
      await workflows.first({ userId: adaId, nodeIds: ['PR_settle'] });
      await ReviewPickRuntime.settled('PR_settle');
      const [first] = await ReviewPickRuntime.runsOf('PR_settle');

      const fork = await DBOS.forkWorkflow(first?.workflowID ?? '', 2, {
        queueName: 'review-picks',
      });
      await fork.getResult();

      expect(Judgments.judgedOf('PR_settle')).toHaveLength(1);
      const settled = picking.settled.filter(
        ({ nodeId }) => nodeId === 'PR_settle',
      );
      expect(settled).toHaveLength(2);
      expect(settled[1]?.now).toEqual(settled[0]?.now);
      expect(settled[0]?.now).toEqual(Judgments.judgedOf('PR_settle')[0]?.now);
    });

    it('settles again after a failed settle without judging again', async () => {
      picking
        .answer({ status: 'budget_reached' })
        .failSettlingOnce(new Error('Database went away'));

      await workflows.first({ userId: adaId, nodeIds: ['PR_retry'] });
      await ReviewPickRuntime.settled('PR_retry');

      expect(Judgments.judgedOf('PR_retry')).toHaveLength(1);
      expect(
        picking.settled.filter(({ nodeId }) => nodeId === 'PR_retry'),
      ).toHaveLength(2);
      expect(Judgments.eventsOf('PR_retry')[0]?.data).toEqual({
        pullRequestNodeId: 'PR_retry',
        outcome: 'budget_reached',
      });
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'review pick runs that fail on DBOS',
  () => {
    it('tells the person it failed when the diff could not be read, without settling or judging again', async () => {
      picking.answer(new Error('GitHub said no'));

      await workflows.first({ userId: adaId, nodeIds: ['PR_unreadable'] });
      await ReviewPickRuntime.settled('PR_unreadable');

      expect(Judgments.judgedOf('PR_unreadable')).toHaveLength(1);
      expect(
        picking.settled.filter(({ nodeId }) => nodeId === 'PR_unreadable'),
      ).toEqual([]);
      expect(Judgments.eventsOf('PR_unreadable')[0]?.data).toEqual({
        pullRequestNodeId: 'PR_unreadable',
        outcome: 'failed',
      });
    });
  },
);

class Reruns {
  static async holdBehindBlocker(blocker: string): Promise<void> {
    picking
      .answer(Judgments.empty())
      .answer(Judgments.empty())
      .answer(Judgments.empty())
      .holdJudging();
    await workflows.first({ userId: adaId, nodeIds: [blocker] });
    await vi.waitFor(() => {
      expect(Judgments.judgedOf(blocker)).toHaveLength(1);
    }, settle);
  }

  static async ask(
    nodeId: string,
    headSha = 'abc123',
    userId = adaId,
  ): Promise<void> {
    await workflows.rerun({ userId, nodeId, headSha });
  }
}

describe.skipIf(databaseUrl === null)('review pick reruns on DBOS', () => {
  it('queues a rerun of a pull request once while its run is waiting, and runs it again later', async () => {
    await Reruns.holdBehindBlocker('PR_blocker');

    await Reruns.ask('PR_rerun');
    await Reruns.ask('PR_rerun');

    expect(await ReviewPickRuntime.runsOf('PR_rerun')).toHaveLength(1);
    picking.release();
    await ReviewPickRuntime.settled('PR_rerun');
    expect(Judgments.judgedOf('PR_rerun')).toHaveLength(1);

    picking.answer(Judgments.empty());
    await Reruns.ask('PR_rerun');
    await ReviewPickRuntime.settled('PR_rerun');

    expect(await ReviewPickRuntime.runsOf('PR_rerun')).toHaveLength(2);
    expect(Judgments.judgedOf('PR_rerun')).toHaveLength(2);
  }, 30_000);

  it('tells everyone who asked for the same pull request and head while its run waited, once each, with one judgment', async () => {
    await Reruns.holdBehindBlocker('PR_blocker_shared');

    await Reruns.ask('PR_shared', 'abc123', adaId);
    await Reruns.ask('PR_shared', 'abc123', graceId);
    await Reruns.ask('PR_shared', 'abc123', graceId);

    expect(await ReviewPickRuntime.runsOf('PR_shared')).toHaveLength(1);
    picking.release();
    await ReviewPickRuntime.settled('PR_shared');

    expect(Judgments.judgedOf('PR_shared')).toHaveLength(1);
    expect(
      Judgments.eventsOf('PR_shared')
        .map(({ audience }) => audience)
        .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
    ).toEqual([
      { kind: 'person', userId: adaId },
      { kind: 'person', userId: graceId },
    ]);
  }, 30_000);

  it('queues a new run for a newer head while a run for the older head is still waiting', async () => {
    await Reruns.holdBehindBlocker('PR_blocker_head');

    await Reruns.ask('PR_head', 'abc123');
    await Reruns.ask('PR_head', 'def456');
    await Reruns.ask('PR_head', 'def456');

    expect(await ReviewPickRuntime.runsOf('PR_head')).toHaveLength(2);
    picking.release();
    await ReviewPickRuntime.settled('PR_head');
  }, 30_000);
});

describe.skipIf(databaseUrl === null)(
  'review pick runs sharing one budget on DBOS',
  () => {
    it('spends the one call two pull requests have room for on whichever runs first, and pauses the other', async () => {
      await workflows.first({
        userId: adaId,
        nodeIds: ['PR_budget_one', 'PR_budget_two'],
      });
      await ReviewPickRuntime.settled('PR_budget');

      expect(budgeted.openai.requests).toHaveLength(1);
      expect(budgeted.spend.recorded).toHaveLength(1);
      expect(
        [
          ...Judgments.eventsOf('PR_budget_one'),
          ...Judgments.eventsOf('PR_budget_two'),
        ].map(({ data }) => data),
      ).toEqual([
        { pullRequestNodeId: 'PR_budget_one', outcome: 'picked' },
        { pullRequestNodeId: 'PR_budget_two', outcome: 'budget_reached' },
      ]);
      await expect(
        budgeted.pickSets.latest({ nodeId: 'PR_budget_two' }),
      ).resolves.toBeNull();
    }, 30_000);
  },
);

describe.skipIf(databaseUrl === null)(
  'review pick first runs started from a workflow with a deadline on DBOS',
  () => {
    it('runs once the queue frees up after the starting workflow deadline has passed, without a deadline of its own', async () => {
      picking.answer(Judgments.empty()).answer(Judgments.empty()).holdJudging();
      await workflows.first({
        userId: adaId,
        nodeIds: ['PR_deadline_blocker'],
      });
      await vi.waitFor(() => {
        expect(Judgments.judgedOf('PR_deadline_blocker')).toHaveLength(1);
      }, settle);
      const starter = DBOS.startWorkflow(
        startsFirstRuns ?? (async () => undefined),
        { timeoutMS: 1_000 },
      );
      await (await starter('PR_deadline')).getResult();

      await new Promise((resolve) => setTimeout(resolve, 2_500));
      picking.release();
      await ReviewPickRuntime.settled('PR_deadline');

      const [run] = await ReviewPickRuntime.runsOf('PR_deadline');
      expect(run?.status).toBe('SUCCESS');
      expect(run?.deadlineEpochMS).toBeUndefined();
      expect(Judgments.eventsOf('PR_deadline')[0]?.data).toEqual({
        pullRequestNodeId: 'PR_deadline',
        outcome: 'empty',
      });
    }, 30_000);
  },
);
