import type { Activity } from '@dash/integrations-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  adaId,
  fixedNow,
  GithubFeedFixtures,
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubFeedHarness } from '#src/github-feed/__tests__/support/github-feed-harness.ts';

const [deployRun] = GithubFeedFixtures.activity().failedRuns;

/** Ada's reads of her organisation, with her rules, as the scheduled reconcile makes them. */
class AdaReads {
  static async harness(
    rules: { repository: string; pattern: string }[],
  ): Promise<GithubFeedHarness> {
    const harness = await new GithubFeedHarness().link({
      userId: adaId,
      login: 'ada',
    });
    harness.records.add(GithubFeedFixtures.target());
    for (const rule of rules) {
      await harness.watchedChecks.addRule({ userId: adaId, ...rule });
    }
    return harness;
  }

  static async read(
    harness: GithubFeedHarness,
    activity: Partial<Activity> = {},
  ): Promise<void> {
    harness.feed.activity = { ...GithubFeedFixtures.activity(), ...activity };
    vi.setSystemTime(new Date(Date.now() + 15 * 60_000));
    await harness.module.reconcile.syncConnection({ connectionId: ownedId });
  }

  static daysLater(days: number): void {
    vi.setSystemTime(new Date(Date.now() + days * 86_400_000));
  }

  static async open(harness: GithubFeedHarness) {
    const open = await harness.needsYou.listOpen({ userId: adaId });
    return open.flatMap((item) => (item.kind === 'major_break' ? [item] : []));
  }

  static passing(workflow: string): Partial<Activity> {
    const [branch] = GithubFeedFixtures.checkReads().defaultBranches;
    return {
      failedRuns: [],
      defaultBranches: branch
        ? [{ ...branch, passedWorkflows: [workflow] }]
        : [],
    };
  }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: fixedNow });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('Major breaks raised by a read', () => {
  it('opens an item naming the repository, workflow and failing run when a watched workflow fails on the default branch', async () => {
    const harness = await AdaReads.harness([
      { repository: '*', pattern: 'ci' },
    ]);

    await AdaReads.read(harness);

    expect(await AdaReads.open(harness)).toMatchObject([
      {
        kind: 'major_break',
        workflow: {
          repository: 'acme/app',
          name: 'ci',
          branch: 'main',
          runNumber: 9,
          runUrl: 'https://github.com/acme/app/actions/runs/9',
        },
      },
    ]);
    expect(harness.published).toMatchObject([
      {
        type: 'needs-you.opened',
        audience: { kind: 'person', userId: adaId },
        data: { kind: 'major_break' },
      },
    ]);
  });
});

describe('Major breaks that are not raised', () => {
  it('opens nothing for a workflow no rule matches, in a repository no rule covers, or without rules', async () => {
    const noRules = await AdaReads.harness([]);
    const otherName = await AdaReads.harness([
      { repository: '*', pattern: 'Deploy to staging' },
    ]);
    const otherRepository = await AdaReads.harness([
      { repository: 'lps-*', pattern: 'ci' },
    ]);

    await AdaReads.read(noRules);
    await AdaReads.read(otherName);
    await AdaReads.read(otherRepository);

    expect(await AdaReads.open(noRules)).toEqual([]);
    expect(await AdaReads.open(otherName)).toEqual([]);
    expect(await AdaReads.open(otherRepository)).toEqual([]);
  });

  it('opens nothing for a failing run on a pull request or on another branch', async () => {
    const harness = await AdaReads.harness([
      { repository: '*', pattern: 'ci' },
    ]);
    if (deployRun === undefined) throw new TypeError('Fixture has no run');

    await AdaReads.read(harness, {
      failedRuns: [
        { ...deployRun, pullRequestId: 'PR_2', branch: 'feature-2' },
        { ...deployRun, externalId: 'WFR_10', branch: 'release' },
      ],
    });

    expect(await AdaReads.open(harness)).toEqual([]);
  });

  it('adds no second item when the workflow fails again before it passes', async () => {
    const harness = await AdaReads.harness([
      { repository: 'app', pattern: 'ci' },
    ]);
    if (deployRun === undefined) throw new TypeError('Fixture has no run');

    await AdaReads.read(harness);
    await AdaReads.read(harness, {
      failedRuns: [{ ...deployRun, externalId: 'WFR_10', runNumber: 10 }],
    });

    expect(await AdaReads.open(harness)).toMatchObject([
      { workflow: { runNumber: 9 } },
    ]);
  });
});

describe('Major breaks ending', () => {
  it('closes the item when the workflow next passes on that branch', async () => {
    const harness = await AdaReads.harness([
      { repository: '*', pattern: 'ci' },
    ]);
    await AdaReads.read(harness);
    harness.published.length = 0;

    await AdaReads.read(harness, AdaReads.passing('ci'));

    expect(await AdaReads.open(harness)).toEqual([]);
    expect(harness.published[0]).toMatchObject({
      type: 'needs-you.resolved',
      audience: { kind: 'person', userId: adaId },
      data: { kind: 'major_break', resolvedAt: expect.any(String) },
    });
  });

  it('leaves the item open when a later read shows no run of the workflow at all', async () => {
    const harness = await AdaReads.harness([
      { repository: '*', pattern: 'ci' },
    ]);
    await AdaReads.read(harness);

    await AdaReads.read(harness, { failedRuns: [] });

    expect(await AdaReads.open(harness)).toHaveLength(1);
  });

  it('leaves the item open when a different workflow passes', async () => {
    const harness = await AdaReads.harness([
      { repository: '*', pattern: 'ci' },
    ]);
    await AdaReads.read(harness);

    await AdaReads.read(harness, AdaReads.passing('lint'));

    expect(await AdaReads.open(harness)).toHaveLength(1);
  });

  it('closes the item once the person stops watching the workflow', async () => {
    const harness = await AdaReads.harness([
      { repository: '*', pattern: 'ci' },
    ]);
    await AdaReads.read(harness);
    const [rule] = await harness.watchedChecks.rulesFor({ userId: adaId });
    await harness.watchedChecks.removeRule({
      userId: adaId,
      id: rule?.id ?? '',
    });

    await AdaReads.read(harness);

    expect(await AdaReads.open(harness)).toEqual([]);
  });
});

describe('Major breaks ending when their workflow stops running', () => {
  it('closes the item on the next sweep once the workflow has had no run for 7 days', async () => {
    const harness = await AdaReads.harness([
      { repository: '*', pattern: 'ci' },
    ]);
    await AdaReads.read(harness);
    AdaReads.daysLater(8);

    await AdaReads.read(harness, { failedRuns: [] });

    expect(await AdaReads.open(harness)).toEqual([]);
  });

  it('closes the item and does not open it again while the old failing run is all a read shows', async () => {
    const harness = await AdaReads.harness([
      { repository: '*', pattern: 'ci' },
    ]);
    await AdaReads.read(harness);
    AdaReads.daysLater(8);

    await AdaReads.read(harness);
    await AdaReads.read(harness);

    expect(await AdaReads.open(harness)).toEqual([]);
  });

  it('keeps the item open when the workflow has had no run for under 7 days', async () => {
    const harness = await AdaReads.harness([
      { repository: '*', pattern: 'ci' },
    ]);
    await AdaReads.read(harness);
    AdaReads.daysLater(6);

    await AdaReads.read(harness, { failedRuns: [] });

    expect(await AdaReads.open(harness)).toHaveLength(1);
  });

  it('keeps an item that is over 7 days old open while the workflow keeps failing', async () => {
    const harness = await AdaReads.harness([
      { repository: '*', pattern: 'ci' },
    ]);
    if (deployRun === undefined) throw new TypeError('Fixture has no run');
    await AdaReads.read(harness);
    AdaReads.daysLater(8);

    await AdaReads.read(harness, {
      failedRuns: [
        {
          ...deployRun,
          externalId: 'WFR_20',
          runNumber: 20,
          updatedAt: new Date(Date.now() - 3_600_000).toISOString(),
        },
      ],
    });

    expect(await AdaReads.open(harness)).toMatchObject([
      { workflow: { runNumber: 9 } },
    ]);
  });
});

describe('Major breaks whose newest run is not failing', () => {
  const failingAt = (days: number, runNumber: number) => {
    if (deployRun === undefined) throw new TypeError('Fixture has no run');
    return {
      failedRuns: [
        {
          ...deployRun,
          externalId: `WFR_${runNumber}`,
          runNumber,
          updatedAt: new Date(Date.now() + days * 86_400_000).toISOString(),
        },
      ],
    };
  };

  it('keeps the item open at day 9 when its last failing run was at day 5 and the newest run is still going or skipped', async () => {
    const harness = await AdaReads.harness([
      { repository: '*', pattern: 'ci' },
    ]);
    await AdaReads.read(harness);
    AdaReads.daysLater(5);
    await AdaReads.read(harness, failingAt(0, 20));
    AdaReads.daysLater(4);

    await AdaReads.read(harness, { failedRuns: [] });

    expect(await AdaReads.open(harness)).toHaveLength(1);
  });

  it('closes the item once 7 days pass with no failing run after the last one', async () => {
    const harness = await AdaReads.harness([
      { repository: '*', pattern: 'ci' },
    ]);
    await AdaReads.read(harness);
    AdaReads.daysLater(5);
    await AdaReads.read(harness, failingAt(0, 20));
    AdaReads.daysLater(8);

    await AdaReads.read(harness, { failedRuns: [] });

    expect(await AdaReads.open(harness)).toEqual([]);
  });
});

describe('Major breaks ending with their repository', () => {
  it('closes the item when the repository is archived', async () => {
    const harness = await AdaReads.harness([
      { repository: '*', pattern: 'ci' },
    ]);
    await AdaReads.read(harness);
    const [repository] = GithubFeedFixtures.activity().repositories;
    if (repository === undefined)
      throw new TypeError('Fixture has no repository');

    await AdaReads.read(harness, {
      failedRuns: [],
      repositories: [{ ...repository, archived: true }],
    });

    expect(await AdaReads.open(harness)).toEqual([]);
  });

  it('closes the item when the repository is no longer in the read', async () => {
    const harness = await AdaReads.harness([
      { repository: '*', pattern: 'ci' },
    ]);
    await AdaReads.read(harness);

    await AdaReads.read(harness, { failedRuns: [], repositories: [] });

    expect(await AdaReads.open(harness)).toEqual([]);
  });

  it('leaves the item open when its workflow was renamed or removed and the repository is still read', async () => {
    const harness = await AdaReads.harness([
      { repository: '*', pattern: 'ci' },
    ]);
    await AdaReads.read(harness);

    await AdaReads.read(harness, AdaReads.passing('ci-renamed'));

    expect(await AdaReads.open(harness)).toMatchObject([
      { workflow: { repository: 'acme/app', name: 'ci' } },
    ]);
  });

  it('leaves the item open while the workflow keeps failing in a repository that is still read', async () => {
    const harness = await AdaReads.harness([
      { repository: '*', pattern: 'ci' },
    ]);
    await AdaReads.read(harness);

    await AdaReads.read(harness);

    expect(await AdaReads.open(harness)).toHaveLength(1);
  });
});
