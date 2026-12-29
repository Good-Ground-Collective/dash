import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BriefingRuns } from '#src/briefing/__tests__/support/briefing-runs.ts';
import { BriefingsHarness } from '#src/briefing/__tests__/support/briefings-harness.ts';
import {
  type Briefings,
  briefingsSchema,
} from '#src/briefing/contracts/briefings.ts';
import {
  adaId,
  fixedNow,
  otherWorkspaceId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const running: BriefingsHarness[] = [];

class Served {
  static harness(): BriefingsHarness {
    const harness = new BriefingsHarness();
    running.push(harness);
    return harness;
  }

  /** What Ada reads while acting in the workspace. */
  static async briefings(
    harness: BriefingsHarness,
    workspaceId: string,
  ): Promise<Briefings> {
    const response = await (
      await harness.start()
    ).inject({
      url: '/briefings',
      headers: BriefingsHarness.cookie(adaId, workspaceId),
    });
    expect(response.statusCode).toBe(200);
    return briefingsSchema.parse(response.json());
  }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: fixedNow });
});

afterEach(async () => {
  await Promise.all(running.splice(0).map(async (harness) => harness.stop()));
  vi.useRealTimers();
});

describe('GET /briefings across workspaces', () => {
  it('shows only the active workspace’s briefing, last run, running run and history', async () => {
    const harness = Served.harness();
    const here = await harness.briefings.record(
      BriefingRuns.succeeded({
        startedAt: new Date('2026-11-27T04:00:00Z'),
        costMicroUsd: 100_000,
      }),
    );
    const there = await harness.briefings.record(
      BriefingRuns.succeeded({
        workspaceId: otherWorkspaceId,
        startedAt: new Date('2026-11-27T08:00:00Z'),
        costMicroUsd: 200_000,
      }),
    );
    await harness.workflows.regenerate({
      userId: adaId,
      workspaceId: otherWorkspaceId,
      trigger: 'manual',
    });

    const body = await Served.briefings(harness, foundingWorkspaceId);
    const away = await Served.briefings(harness, otherWorkspaceId);

    expect(body).toMatchObject({
      latest: here,
      lastRun: here,
      history: [here],
      running: null,
      budget: { spentUsd: 0.1, runs: 1 },
    });
    expect(away).toMatchObject({
      latest: there,
      lastRun: there,
      history: [there],
      running: { runId: 'run-1' },
      budget: { spentUsd: 0.2, runs: 1 },
    });
  });
});

describe('GET /briefings budget across workspaces', () => {
  it('shows the active workspace’s spend, runs and cap, and none of another’s', async () => {
    const harness = Served.harness();
    await harness.choose(otherWorkspaceId, {
      briefingMonthlyBudgetMicroUsd: 200_000,
    });
    await harness.briefings.record(
      BriefingRuns.succeeded({ costMicroUsd: 700_000 }),
    );
    await harness.briefings.record(
      BriefingRuns.succeeded({
        workspaceId: otherWorkspaceId,
        costMicroUsd: 250_000,
      }),
    );

    const here = await Served.briefings(harness, foundingWorkspaceId);
    const there = await Served.briefings(harness, otherWorkspaceId);

    expect(here.budget).toMatchObject({
      spentUsd: 0.7,
      capUsd: 1,
      runs: 1,
      reached: false,
    });
    expect(there.budget).toMatchObject({
      spentUsd: 0.25,
      capUsd: 0.2,
      runs: 1,
      reached: true,
    });
  });

  it('counts from the start of the month on the active workspace’s clock', async () => {
    const harness = Served.harness();
    await harness.choose(otherWorkspaceId, { timeZone: 'Asia/Tokyo' });
    for (const workspaceId of [foundingWorkspaceId, otherWorkspaceId]) {
      await harness.briefings.record(
        BriefingRuns.succeeded({
          workspaceId,
          startedAt: new Date('2026-10-31T16:00:00Z'),
          costMicroUsd: 300_000,
        }),
      );
    }

    const here = await Served.briefings(harness, foundingWorkspaceId);
    const there = await Served.briefings(harness, otherWorkspaceId);

    expect(here.budget).toMatchObject({ spentUsd: 0, runs: 0 });
    expect(there.budget).toMatchObject({ spentUsd: 0.3, runs: 1 });
  });
});

describe('The briefing routes for a person outside the workspace', () => {
  it('refuses a former member of the workspace, and shows them their briefings again once they rejoin', async () => {
    const harness = Served.harness();
    const kept = await harness.briefings.record(BriefingRuns.succeeded());
    const app = await harness.start();
    const headers = BriefingsHarness.cookie(adaId);
    harness.workspaces.removeMember({
      userId: adaId,
      workspaceId: foundingWorkspaceId,
    });

    const read = await app.inject({ url: '/briefings', headers });
    const regenerate = await app.inject({
      method: 'POST',
      url: '/briefing/regenerate',
      headers,
    });
    await harness.workspaces.addMember({
      userId: adaId,
      workspaceId: foundingWorkspaceId,
      role: 'member',
    });

    for (const refused of [read, regenerate]) {
      expect(refused.statusCode).toBe(409);
      expect(refused.json()).toMatchObject({ code: 'NO_ACTIVE_WORKSPACE' });
    }
    expect(harness.workflows.requests).toEqual([]);
    await expect(
      Served.briefings(harness, foundingWorkspaceId),
    ).resolves.toMatchObject({
      history: [kept],
    });
  });

  it('answers 401 to a service’s session', async () => {
    const harness = Served.harness();
    const app = await harness.start();
    const headers = {
      cookie: `${BriefingsHarness.cookie(adaId).cookie}; kind=service`,
    };

    const read = await app.inject({ url: '/briefings', headers });
    const regenerate = await app.inject({
      method: 'POST',
      url: '/briefing/regenerate',
      headers,
    });

    expect([read.statusCode, regenerate.statusCode]).toEqual([401, 401]);
    expect(harness.workflows.requests).toEqual([]);
  });
});
