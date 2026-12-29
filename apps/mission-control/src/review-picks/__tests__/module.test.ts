import { describe, expect, it } from 'vitest';

import { InMemoryReviewPickSpend } from '#src/review-picks/__tests__/support/in-memory-review-pick-spend.ts';
import { ReviewPicksModule } from '#src/review-picks/module.ts';
import type { ReviewRequestWatch } from '#src/github-feed/services/review-request-watch/review-request-watch.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import { PostgresDatabase } from '#src/platform/services/database/database.ts';
import { SpendReviewPickBudget } from '#src/review-picks/services/review-pick-budget/review-pick-budget.ts';
import { OpenAiReviewPicker } from '#src/review-picks/services/review-picker/review-picker.ts';
import { FakeOpenAi } from '#src/spend/__tests__/support/fake-open-ai.ts';
import { InMemoryWorkspaceSettingsRepository } from '#src/workspaces/__tests__/support/settings/in-memory-workspace-settings-repository.ts';
import { FixedWorkspaceTimeZones } from '#src/spend/__tests__/support/fixed-workspace-time-zones.ts';
import { InMemoryWorkspaces } from '#src/workspaces/__tests__/support/in-memory-workspaces.ts';

const defaultSettings = {
  model: 'gpt-test',
  prices: {
    inputUsdPerMTok: 0.1,
    cachedInputUsdPerMTok: 0.01,
    outputUsdPerMTok: 0.5,
  },
  maxInputBytes: 120_000,
  maxOutputTokens: 1_000,
};

const reviewPickSettings = {
  ...defaultSettings,
  apiKey: 'test',
  monthlyBudgetUsd: 10,
};

class Budgets {
  static worstCase(): number {
    return new OpenAiReviewPicker({
      client: new FakeOpenAi().client(),
      settings: defaultSettings,
    }).worstCaseCostMicroUsd();
  }

  static async standingAfter(props: { spentMicroUsd: number }) {
    const spend = new InMemoryReviewPickSpend();
    await spend.record({
      workspaceId: '00000000-0000-4000-8000-00000000000b',
      userId: '00000000-0000-4000-8000-00000000000a',
      pullRequestNodeId: 'PR_1',
      headSha: 'abc123',
      model: null,
      tokens: { input: 0, cachedInput: 0, output: 0, reasoning: 0 },
      costMicroUsd: props.spentMicroUsd,
      spentAt: new Date('2026-11-10T12:00:00.000Z'),
    });
    const budget = new SpendReviewPickBudget({
      spend,
      timeZones: new FixedWorkspaceTimeZones({ fallback: 'America/New_York' }),
      workspaceSettings: InMemoryWorkspaceSettingsRepository.settings(),
      worstCaseMicroUsd: Budgets.worstCase(),
    });
    return budget.standing({
      now: new Date('2026-11-26T12:00:00.000Z'),
      workspaceId: '00000000-0000-4000-8000-00000000000b',
    });
  }
}

const watched: ReviewRequestWatch[] = [];

class Modules {
  static on(reviewPicks: typeof reviewPickSettings | null) {
    return ReviewPicksModule.on({
      database: new PostgresDatabase({
        url: 'postgres://dash:dash@127.0.0.1:1/dash',
      }),
      config: { reviewPicks },
      liveEvents: new InProcessLiveEvents(),
      identity: { session: async () => null },
      workspaces: new InMemoryWorkspaces(),
      workspaceTimeZones: new FixedWorkspaceTimeZones({}),
      workspaceSettings: InMemoryWorkspaceSettingsRepository.settings(),
      feed: {
        pullDiffs: {
          read: () => Promise.reject(new Error('Not read in this test')),
        },
        watchReviewRequests: (watch) => {
          watched.push(watch);
        },
      },
    });
  }
}

describe('ReviewPicksModule.on', () => {
  it('has no picking and no budget without settings', () => {
    const module = Modules.on(null);

    expect([module.picking, module.budget]).toEqual([null, null]);
  });

  it('hands the feed its requests to watch, which hear nothing without settings', async () => {
    watched.length = 0;
    const module = Modules.on(null);

    expect(watched).toEqual([module.requests]);
    await expect(
      module.requests.seen({
        userId: '00000000-0000-4000-8000-00000000000a',
        connectionId: 'acme',
        workspaceId: 'workspace-1',
        pullRequestNodeIds: ['PR_1'],
      }),
    ).resolves.toBeUndefined();
  });

  it('picks within a budget once there are settings', () => {
    const module = Modules.on(reviewPickSettings);

    expect(module.picking).not.toBeNull();
    expect(module.budget).not.toBeNull();
  });
});

describe('the budget at the picker’s worst case', () => {
  it('prices a call from the picker’s own input cap, below the old one-token-a-byte stand-in', () => {
    expect(Budgets.worstCase()).toBeGreaterThan(0);
    expect(Budgets.worstCase()).toBeLessThan(12_500);
  });

  it('leaves room in a default budget until one more worst-case call could pass the cap', async () => {
    const worstCase = Budgets.worstCase();
    const room = await Budgets.standingAfter({
      spentMicroUsd: 10_000_000 - worstCase,
    });
    const over = await Budgets.standingAfter({
      spentMicroUsd: 10_000_000 - worstCase + 1,
    });

    expect([room.reached, over.reached]).toEqual([false, true]);
  });
});

describe('InMemoryReviewPickSpend', () => {
  it('counts a duplicate record of the same pull request head and moment once', async () => {
    const spend = new InMemoryReviewPickSpend();
    const workspaceId = '00000000-0000-4000-8000-00000000000b';
    const call = {
      workspaceId,
      userId: '00000000-0000-4000-8000-00000000000a',
      pullRequestNodeId: 'PR_1',
      headSha: 'abc123',
      model: null,
      tokens: { input: 0, cachedInput: 0, output: 0, reasoning: 0 },
      costMicroUsd: 500,
      spentAt: new Date('2026-11-10T12:00:00.000Z'),
    };

    await spend.record(call);
    await spend.record({ ...call, spentAt: new Date(call.spentAt) });

    await expect(
      spend.spentSince({
        workspaceId,
        since: new Date('2026-11-01T00:00:00.000Z'),
      }),
    ).resolves.toBe(500);
  });
});
