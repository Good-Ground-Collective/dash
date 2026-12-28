import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  adaId,
  fixedNow,
  GithubFeedFixtures,
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import type { GithubFeedHarness } from '#src/github-feed/__tests__/support/github-feed-harness.ts';
import type {
  BrokenWorkflow,
  OpenMajorBreak,
} from '#src/github-feed/contracts/major-break.ts';
import { MajorBreakDecisions } from '#src/github-feed/services/major-break-watch/major-break-decisions.ts';
import { WatchedCheckPolicy } from '#src/github-feed/services/watched-checks/watched-check-policy.ts';
import { AdaReads } from '#src/github-feed/services/major-break-watch/__tests__/support/ada-reads.ts';

const [deployRun] = GithubFeedFixtures.activity().failedRuns;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: fixedNow });
});

afterEach(() => {
  vi.useRealTimers();
});

class Decisions {
  static kept(harness: GithubFeedHarness) {
    return [...harness.majorBreakDecisions.kept.values()].map(
      ({ runNumber, outcome, reason, rule, ranAt }) => ({
        runNumber,
        outcome,
        reason,
        rule,
        ranAt,
      }),
    );
  }
}

describe('Major break decisions raised by a read', () => {
  it('records a raised decision naming the rule that matched', async () => {
    const harness = await AdaReads.harness([
      { repository: '*', pattern: 'ci' },
    ]);

    await AdaReads.read(harness);

    expect(Decisions.kept(harness)).toEqual([
      {
        runNumber: 9,
        outcome: 'raised',
        reason: 'rule',
        rule: { repository: '*', pattern: 'ci' },
        ranAt: new Date('2026-11-26T09:00:00Z'),
      },
    ]);
    expect(await AdaReads.open(harness)).toHaveLength(1);
  });

  it('records a raised decision for a repository that says to watch the workflow, with no rule', async () => {
    const harness = await AdaReads.harness([]);
    await harness.watchedChecks.setOverride({
      userId: adaId,
      repository: 'acme/app',
      checkName: 'ci',
      mode: 'watch',
    });

    await AdaReads.read(harness);

    expect(Decisions.kept(harness)).toMatchObject([
      { outcome: 'raised', reason: 'repository_watch', rule: null },
    ]);
    expect(await AdaReads.open(harness)).toHaveLength(1);
  });
});

describe('Major break decisions not raised', () => {
  it('records a failing run no rule matches as not raised, and opens nothing', async () => {
    const harness = await AdaReads.harness([
      { repository: '*', pattern: 'Deploy to staging' },
    ]);

    await AdaReads.read(harness);

    expect(Decisions.kept(harness)).toMatchObject([
      { runNumber: 9, outcome: 'not_raised', reason: 'no_rule', rule: null },
    ]);
    expect(await AdaReads.open(harness)).toEqual([]);
  });

  it('records a failing run in a repository that ignores the workflow as not raised', async () => {
    const harness = await AdaReads.harness([
      { repository: '*', pattern: 'ci' },
    ]);
    await harness.watchedChecks.setOverride({
      userId: adaId,
      repository: 'acme/app',
      checkName: 'ci',
      mode: 'ignore',
    });

    await AdaReads.read(harness);

    expect(Decisions.kept(harness)).toMatchObject([
      { outcome: 'not_raised', reason: 'repository_ignored' },
    ]);
    expect(await AdaReads.open(harness)).toEqual([]);
  });

  it('records a watched failing run older than a break stays open for as too old, which opens nothing', async () => {
    const harness = await AdaReads.harness([
      { repository: '*', pattern: 'ci' },
    ]);
    AdaReads.daysLater(9);

    await AdaReads.read(harness);

    expect(Decisions.kept(harness)).toMatchObject([
      { runNumber: 9, outcome: 'not_raised', reason: 'too_old', rule: null },
    ]);
    expect(await AdaReads.open(harness)).toEqual([]);
  });
});

describe('Major break decisions about open breaks', () => {
  it('records an open break as in progress when the read shows neither a failing nor a passing run of it', async () => {
    const harness = await AdaReads.harness([
      { repository: '*', pattern: 'ci' },
    ]);
    await AdaReads.read(harness);
    harness.majorBreakDecisions.kept.clear();

    await AdaReads.read(harness, { failedRuns: [] });

    expect(Decisions.kept(harness)).toEqual([
      {
        runNumber: 9,
        outcome: 'not_raised',
        reason: 'in_progress',
        rule: null,
        ranAt: null,
      },
    ]);
    expect(await AdaReads.open(harness)).toHaveLength(1);
  });

  it('records no in-progress decision when the workflow passed, or for a different workflow that passed', async () => {
    const harness = await AdaReads.harness([
      { repository: '*', pattern: 'ci' },
    ]);
    await AdaReads.read(harness);
    harness.majorBreakDecisions.kept.clear();

    await AdaReads.read(harness, AdaReads.passing('ci'));

    expect(Decisions.kept(harness)).toEqual([]);
    expect(await AdaReads.open(harness)).toEqual([]);
  });
});

describe('Major break decisions kept across reads', () => {
  it('keeps one decision for a run every read since has decided the same way, moving when it was last decided forward', async () => {
    const harness = await AdaReads.harness([
      { repository: '*', pattern: 'ci' },
    ]);

    await AdaReads.read(harness);
    const [first] = [...harness.majorBreakDecisions.kept.values()];
    await AdaReads.read(harness);
    const [second] = [...harness.majorBreakDecisions.kept.values()];

    expect(harness.majorBreakDecisions.kept.size).toBe(1);
    expect(second?.firstDecidedAt).toEqual(first?.firstDecidedAt);
    expect(second?.decidedAt.getTime()).toBeGreaterThan(
      first?.decidedAt.getTime() ?? Infinity,
    );
  });

  it('prunes expired decisions on a read that decides nothing', async () => {
    const harness = await AdaReads.harness([
      { repository: '*', pattern: 'ci' },
    ]);
    await AdaReads.read(harness);
    AdaReads.daysLater(8);

    await AdaReads.read(harness, AdaReads.passing('ci'));

    expect(Decisions.kept(harness)).toEqual([]);
  });

  it('keeps a decision for each way a run was decided', async () => {
    const harness = await AdaReads.harness([]);
    await AdaReads.read(harness);
    await harness.watchedChecks.addRule({
      userId: adaId,
      repository: '*',
      pattern: 'ci',
    });

    await AdaReads.read(harness);

    expect(
      Decisions.kept(harness)
        .map(({ reason }) => reason)
        .toSorted(),
    ).toEqual(['no_rule', 'rule']);
  });
});

describe('Major break decisions for a later failing run', () => {
  it('adds no second raised decision when a later failing run follows the one that opened the break', async () => {
    const harness = await AdaReads.harness([
      { repository: '*', pattern: 'ci' },
    ]);
    if (deployRun === undefined) throw new TypeError('Fixture has no run');
    await AdaReads.read(harness);

    await AdaReads.read(harness, {
      failedRuns: [
        {
          ...deployRun,
          externalId: 'WFR_10',
          runNumber: 10,
          updatedAt: new Date().toISOString(),
        },
      ],
    });

    expect(
      Decisions.kept(harness)
        .map(({ runNumber, outcome, reason }) => ({
          runNumber,
          outcome,
          reason,
        }))
        .toSorted((a, b) => a.runNumber - b.runNumber),
    ).toEqual([
      { runNumber: 9, outcome: 'raised', reason: 'rule' },
      { runNumber: 10, outcome: 'not_raised', reason: 'already_open' },
    ]);
    expect(await AdaReads.open(harness)).toHaveLength(1);
  });
});

describe('Major break decisions deleted after 7 days', () => {
  it('deletes the person’s decisions last reached more than 7 days before a later read', async () => {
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
          externalId: 'WFR_10',
          runNumber: 10,
          updatedAt: new Date().toISOString(),
        },
      ],
    });

    expect(Decisions.kept(harness)).toMatchObject([
      { runNumber: 10, reason: 'already_open' },
    ]);
  });
});

describe('Major break decisions that cannot be kept', () => {
  it('still opens the break, and settles the read, when keeping the decision fails', async () => {
    const harness = await AdaReads.harness([
      { repository: '*', pattern: 'ci' },
    ]);
    harness.majorBreakDecisions.failing = new Error('The database is down');
    harness.feed.activity = GithubFeedFixtures.activity();

    const outcome = await harness.module.reconcile.syncConnection({
      connectionId: ownedId,
    });

    expect(outcome.status).toBe('synced');
    expect(await AdaReads.open(harness)).toHaveLength(1);
    expect(harness.majorBreakDecisions.kept.size).toBe(0);
  });
});

const readAt = new Date('2026-12-04T12:00:00.000Z');

class Reading {
  static failing(runNumber: number): BrokenWorkflow {
    return {
      repository: 'acme/widgets',
      workflow: 'ci',
      branch: 'main',
      runNumber,
      runUrl: `https://github.com/acme/widgets/actions/runs/${String(runNumber)}`,
      ranAt: readAt,
    };
  }

  static open(runNumber: number): OpenMajorBreak {
    const { ranAt: _ranAt, ...open } = Reading.failing(runNumber);
    return open;
  }

  static decide(props: { failing: number; open: number }) {
    return MajorBreakDecisions.of({
      policy: new WatchedCheckPolicy({
        rules: [{ repository: '*', pattern: 'ci' }],
      }),
      failing: [Reading.failing(props.failing)],
      open: [Reading.open(props.open)],
      passing: () => false,
      readable: () => true,
      idleBefore: new Date(readAt.getTime() - 8 * 86_400_000),
    });
  }
}

describe('MajorBreakDecisions about a workflow whose break is already open', () => {
  it('does not raise a later failing run while an earlier run’s break is open', () => {
    expect(Reading.decide({ failing: 5, open: 3 })).toMatchObject([
      { runNumber: 5, outcome: 'not_raised', reason: 'already_open' },
    ]);
  });

  it('keeps the failing run that opened the break raised, with its rule', () => {
    expect(Reading.decide({ failing: 3, open: 3 })).toMatchObject([
      {
        runNumber: 3,
        outcome: 'raised',
        reason: 'rule',
        rule: { repository: '*', pattern: 'ci' },
      },
    ]);
  });
});
