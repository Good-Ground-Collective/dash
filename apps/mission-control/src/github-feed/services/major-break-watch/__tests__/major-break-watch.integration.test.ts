import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  fixedNow,
  GithubFeedFixtures,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { AdaReads } from '#src/github-feed/services/major-break-watch/__tests__/support/ada-reads.ts';

const [deployRun] = GithubFeedFixtures.activity().failedRuns;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: fixedNow });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('Major breaks ending when their workflow stops running', () => {
  it('closes the item on the next sweep once the workflow has had no failing run for 7 days and the margin', async () => {
    const harness = await AdaReads.harness([
      { repository: '*', pattern: 'ci' },
    ]);
    await AdaReads.read(harness);
    AdaReads.daysLater(9);

    await AdaReads.read(harness, { failedRuns: [] });

    expect(await AdaReads.open(harness)).toEqual([]);
  });

  it('closes the item and does not open it again while the old failing run is all a read shows', async () => {
    const harness = await AdaReads.harness([
      { repository: '*', pattern: 'ci' },
    ]);
    await AdaReads.read(harness);
    AdaReads.daysLater(9);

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

describe('Major breaks of a weekly workflow', () => {
  it('keeps the same item, with no new notification, across the next failing run of a weekly workflow', async () => {
    const harness = await AdaReads.harness([
      { repository: '*', pattern: 'ci' },
    ]);
    if (deployRun === undefined) throw new TypeError('Fixture has no run');
    await AdaReads.read(harness);
    const [first] = await AdaReads.open(harness);
    expect(first).toBeDefined();
    AdaReads.daysLater(7);

    await AdaReads.read(harness, { failedRuns: [] });
    expect(await AdaReads.open(harness)).toMatchObject([{ id: first?.id }]);

    await AdaReads.read(harness, {
      failedRuns: [
        {
          ...deployRun,
          externalId: 'WFR_20',
          runNumber: 20,
          updatedAt: new Date(Date.now() - 60_000).toISOString(),
        },
      ],
    });

    expect(await AdaReads.open(harness)).toMatchObject([{ id: first?.id }]);
    expect(
      harness.published.filter(({ type }) => type === 'needs-you.opened'),
    ).toHaveLength(1);
    expect(
      harness.published.filter(({ type }) => type === 'needs-you.resolved'),
    ).toEqual([]);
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

  it('keeps the item open just past 7 days after the last failing run, inside the margin', async () => {
    const harness = await AdaReads.harness([
      { repository: '*', pattern: 'ci' },
    ]);
    await AdaReads.read(harness);
    AdaReads.daysLater(5);
    await AdaReads.read(harness, failingAt(0, 20));
    AdaReads.daysLater(7.1);

    await AdaReads.read(harness, { failedRuns: [] });

    expect(await AdaReads.open(harness)).toHaveLength(1);
  });

  it('closes the item just past 8 days (7 plus the margin) with no failing run after the last one', async () => {
    const harness = await AdaReads.harness([
      { repository: '*', pattern: 'ci' },
    ]);
    await AdaReads.read(harness);
    AdaReads.daysLater(5);
    await AdaReads.read(harness, failingAt(0, 20));
    AdaReads.daysLater(8.1);

    await AdaReads.read(harness, { failedRuns: [] });

    expect(await AdaReads.open(harness)).toEqual([]);
  });
});
