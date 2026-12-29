import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  reviewPicksBudgetReportSchema,
  reviewPicksReportSchema,
} from '#src/review-picks/contracts/review-picks-report.ts';
import {
  adaId,
  graceId,
  graceWorkspaceId,
  nodeId,
  now,
  resetsAt,
  ReviewPicksFixtures,
} from '#src/review-picks/exposures/review-picks-routes/__tests__/support/review-picks-fixtures.ts';
import { ReviewPicksSetups } from '#src/review-picks/exposures/review-picks-routes/__tests__/support/review-picks-setups.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now });
});

afterEach(async () => {
  await ReviewPicksSetups.stopAll();
  vi.useRealTimers();
});

describe('review picks routes without a session', () => {
  it('answers 401 to every route', async () => {
    const served = ReviewPicksSetups.served();

    const read = await served.get(`/review-picks/${nodeId}`, null);
    const reevaluation = await served.reevaluate(nodeId, null);
    const budget = await served.get('/review-picks/budget', null);

    const answered = [read, reevaluation, budget];
    expect(answered.map((each) => each.statusCode)).toEqual([401, 401, 401]);
    expect(served.reruns.asked).toEqual([]);
    expect(served.budget.standingCalls).toBe(0);
  });
});

describe('review picks routes for a session in a workspace the person has left', () => {
  it('answers 409 to every route, asking and queueing nothing', async () => {
    const served = ReviewPicksSetups.served();
    served.removeAda();

    const read = await served.get(`/review-picks/${nodeId}`);
    const reevaluation = await served.reevaluate();
    const budget = await served.get('/review-picks/budget');

    for (const response of [read, reevaluation, budget]) {
      expect(response.statusCode).toBe(409);
      expect(response.json()).toMatchObject({ code: 'NO_ACTIVE_WORKSPACE' });
    }
    expect(served.pulls.asked).toEqual([]);
    expect(served.reruns.asked).toEqual([]);
    expect(served.budget.standingCalls).toBe(0);
  });
});

describe('review picks routes for a pull request the person cannot read', () => {
  it('answers 404 PULL_REQUEST_NOT_FOUND without showing another person’s picks', async () => {
    const served = ReviewPicksSetups.served();
    await served.pickSets.store({
      workspaceId: foundingWorkspaceId,
      set: ReviewPicksFixtures.set(),
    });

    const read = await served.get(`/review-picks/${nodeId}`, graceId);
    const reevaluation = await served.reevaluate(nodeId, graceId);

    expect([read.statusCode, reevaluation.statusCode]).toEqual([404, 404]);
    expect(read.json()).toMatchObject({ code: 'PULL_REQUEST_NOT_FOUND' });
    expect(reevaluation.json()).toMatchObject({
      code: 'PULL_REQUEST_NOT_FOUND',
    });
    expect(served.pulls.asked).toEqual([
      { workspaceId: graceWorkspaceId, userId: graceId, nodeId },
      { workspaceId: graceWorkspaceId, userId: graceId, nodeId },
    ]);
    expect(served.reruns.asked).toEqual([]);
    for (const body of [read.json(), reevaluation.json()]) {
      expect(body).not.toHaveProperty('picks');
      expect(body).not.toHaveProperty('budget');
      expect(body).not.toHaveProperty('configured');
    }
    expect(served.pickSets.latestCalls).toBe(0);
    expect(served.budget.standingCalls).toBe(0);
    expect(served.throttle.attempts).toBe(0);
  });

  it('does not count a refused person’s clicks against their re-evaluations', async () => {
    const served = ReviewPicksSetups.served({ configured: true, perPerson: 1 });

    await served.reevaluate('PR_unknown', adaId);
    await served.reevaluate('PR_unknown', adaId);
    const queued = await served.reevaluate(nodeId, adaId);

    expect(queued.statusCode).toBe(202);
  });
});

describe('GET /review-picks/:pullId', () => {
  it('reports no picks and the budget while the pull request has no set', async () => {
    const served = ReviewPicksSetups.served();

    const response = await served.get(`/review-picks/${nodeId}`);

    expect(response.statusCode).toBe(200);
    expect(reviewPicksReportSchema.parse(response.json())).toEqual({
      configured: true,
      budget: {
        month: '2026-11',
        spentUsd: 2.5,
        capUsd: 10,
        reached: false,
        resetsAt: resetsAt.toISOString(),
      },
      stoppedBecause: null,
      headSha: 'bbb222',
      picks: null,
    });
  });

  it('returns a stored set with its picks, but not the hunk id', async () => {
    const served = ReviewPicksSetups.served();
    await served.pickSets.store({
      workspaceId: foundingWorkspaceId,
      set: ReviewPicksFixtures.set({ truncated: true }),
    });

    const response = await served.get(`/review-picks/${nodeId}`);

    expect(response.json().picks).toEqual({
      status: 'picked',
      headSha: 'bbb222',
      outdated: false,
      pickedAt: '2026-11-25T09:30:00.000Z',
      truncated: true,
      picks: [
        {
          path: 'src/cart.ts',
          header: '@@ -10,2 +10,2 @@ roundTotal',
          newStart: 10,
          newEnd: 11,
          reason: 'Rounds half up where the receipt rounds half even.',
          lines: [
            { kind: 'removed', text: 'return Math.floor(total);' },
            { kind: 'added', text: 'return Math.round(total);' },
          ],
          moreLines: 3,
        },
      ],
    });
  });
});

describe('GET /review-picks/:pullId sets that found nothing', () => {
  it.each(['failed', 'empty'] as const)(
    'returns a %s set with no picks',
    async (status) => {
      const served = ReviewPicksSetups.served();
      await served.pickSets.store({
        workspaceId: foundingWorkspaceId,
        set: ReviewPicksFixtures.set({
          status,
          picks: [],
          failure: status === 'failed' ? 'provider' : null,
        }),
      });

      const response = await served.get(`/review-picks/${nodeId}`);

      expect(response.json().picks).toMatchObject({ status, picks: [] });
    },
  );
});

describe('GET /review-picks/:pullId picks against the head and the budget', () => {
  it('says the picks are outdated once the pull request has a newer head', async () => {
    const served = ReviewPicksSetups.served();
    await served.pickSets.store({
      workspaceId: foundingWorkspaceId,
      set: ReviewPicksFixtures.set({ headSha: 'aaa111' }),
    });

    const response = await served.get(`/review-picks/${nodeId}`);

    expect(response.json()).toMatchObject({
      headSha: 'bbb222',
      picks: { headSha: 'aaa111', outdated: true },
    });
  });

  it('reports the budget as reached with when it resets', async () => {
    const served = ReviewPicksSetups.served();
    served.budget.reached = true;

    const response = await served.get(`/review-picks/${nodeId}`);

    expect(response.json()).toMatchObject({
      configured: true,
      budget: { reached: true, resetsAt: resetsAt.toISOString() },
      stoppedBecause: 'monthly_budget_used',
    });
  });

  it('reports the month and when it resets even without settings, but still shows the stored set', async () => {
    const served = ReviewPicksSetups.served({
      configured: false,
      perPerson: 5,
    });
    await served.pickSets.store({
      workspaceId: foundingWorkspaceId,
      set: ReviewPicksFixtures.set(),
    });

    const response = await served.get(`/review-picks/${nodeId}`);

    expect(response.json()).toMatchObject({
      configured: false,
      budget: {
        month: '2026-11',
        spentUsd: 0,
        capUsd: 0,
        reached: false,
        resetsAt: resetsAt.toISOString(),
      },
      stoppedBecause: 'not_configured',
      picks: { status: 'picked' },
    });
  });
});

describe('GET /review-picks/budget', () => {
  it('reports the month’s spend against the cap without naming a pull request', async () => {
    const served = ReviewPicksSetups.served();

    const response = await served.get('/review-picks/budget', graceId);

    expect(response.statusCode).toBe(200);
    expect(reviewPicksBudgetReportSchema.parse(response.json())).toEqual({
      configured: true,
      budget: {
        month: '2026-11',
        spentUsd: 2.5,
        capUsd: 10,
        reached: false,
        resetsAt: resetsAt.toISOString(),
      },
      stoppedBecause: null,
    });
    expect(served.pulls.asked).toEqual([]);
    expect(served.budget.askedFor).toEqual([graceWorkspaceId]);
  });

  it('reports the budget as reached with when it resets', async () => {
    const served = ReviewPicksSetups.served();
    served.budget.reached = true;

    const response = await served.get('/review-picks/budget');

    expect(response.json()).toMatchObject({
      budget: { reached: true, resetsAt: resetsAt.toISOString() },
      stoppedBecause: 'monthly_budget_used',
    });
  });

  it('says picking is not configured, dated by the workspace’s month', async () => {
    vi.setSystemTime(new Date('2026-11-30T20:00:00.000Z'));
    const served = ReviewPicksSetups.unconfiguredIn('Pacific/Auckland');

    const response = await served.get('/review-picks/budget');

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      configured: false,
      budget: {
        month: '2026-12',
        spentUsd: 0,
        capUsd: 0,
        reached: false,
        resetsAt: '2026-12-31T11:00:00.000Z',
      },
      stoppedBecause: 'not_configured',
    });
  });
});

describe('POST /review-picks/:pullId/re-evaluate', () => {
  it('queues a rerun at the pull request’s head and answers 202', async () => {
    const served = ReviewPicksSetups.served();

    const response = await served.reevaluate();

    expect(response.statusCode).toBe(202);
    expect(response.json()).toEqual({ status: 'queued' });
    expect(served.reruns.asked).toEqual([
      {
        userId: adaId,
        workspaceId: foundingWorkspaceId,
        nodeId,
        headSha: 'bbb222',
      },
    ]);
  });

  it('refuses with 409 and when the budget resets once it is reached, enqueuing nothing', async () => {
    const served = ReviewPicksSetups.served();
    served.budget.reached = true;

    const response = await served.reevaluate();

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({
      code: 'REVIEW_PICKS_BUDGET_USED',
      resetsAt: resetsAt.toISOString(),
    });
    expect(served.reruns.asked).toEqual([]);
  });

  it('refuses with 503 without settings, enqueuing nothing', async () => {
    const served = ReviewPicksSetups.served({
      configured: false,
      perPerson: 5,
    });

    const response = await served.reevaluate();

    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      code: 'REVIEW_PICKS_NOT_CONFIGURED',
    });
    expect(served.reruns.asked).toEqual([]);
  });

  it('refuses with 429 and retry-after once the person has asked too often, enqueuing nothing more', async () => {
    const served = ReviewPicksSetups.served({ configured: true, perPerson: 2 });
    await served.reevaluate();
    await served.reevaluate();
    vi.advanceTimersByTime(100_000);

    const response = await served.reevaluate();

    expect(response.statusCode).toBe(429);
    expect(response.json()).toMatchObject({
      code: 'REVIEW_PICKS_RATE_LIMITED',
    });
    expect(response.headers['retry-after']).toBe('500');
    expect(served.reruns.asked).toHaveLength(2);
  });
});
