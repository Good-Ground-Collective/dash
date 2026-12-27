import {
  ProjectsTokenRejectedError,
  TrackerAccountUnsupportedError,
  TrackerRateLimitedError,
} from '@dash/integrations-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  fixedNow,
  ObjectivesFixtures,
  ownedId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { Reconciling } from '#src/objectives/__tests__/support/reconciling.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: fixedNow });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('TrackedObjectiveReconcile', () => {
  it('reads the connection’s installation and account and stores what it found', async () => {
    const reconciling = new Reconciling();

    expect(await reconciling.sync()).toEqual({
      status: 'synced',
      workspaceId: foundingWorkspaceId,
    });
    expect(reconciling.tracker.queries).toEqual([
      {
        installationId: '42',
        account: { login: 'acme', kind: 'organization' },
        projectIds: ['PVT_launch'],
      },
    ]);
    expect(reconciling.stored()?.records.initiatives).toHaveLength(4);
  });

  it('keeps the last good rows and records why a later read failed', async () => {
    const reconciling = new Reconciling();
    await reconciling.sync();
    reconciling.tracker.failure = Object.assign(new Error('Bad credentials'), {
      status: 401,
    });

    expect(await reconciling.sync()).toMatchObject({ status: 'failed' });
    expect(reconciling.stored()).toMatchObject({
      lastError: 'The tracker answered 401. Dash tries again at the next sync.',
      lastSyncedAt: fixedNow,
    });
    expect(reconciling.stored()?.records.epics).toHaveLength(3);
  });

  it('explains that a personal account’s Projects are not read', async () => {
    const reconciling = new Reconciling();
    reconciling.tracker.failure = new TrackerAccountUnsupportedError({
      provider: 'github',
      accountKind: 'user',
    });

    expect(await reconciling.sync()).toMatchObject({ status: 'failed' });
    expect(reconciling.stored()?.lastError).toBe(
      'GitHub doesn’t let apps read a personal account’s Projects. Add a Projects token in Settings › GitHub to read them.',
    );
  });
});

describe('TrackedObjectiveReconcile mapped stages', () => {
  it('stores each record at the stage its organization’s mapping says', async () => {
    const reconciling = new Reconciling();
    const { id: mappingId } = await reconciling.trackerMappings.findOrCreate({
      workspaceId: foundingWorkspaceId,
      provider: 'github',
      scopeKey: 'github:acme',
    });
    const row = { mappingId, stage: 'review', source: 'label' } as const;
    await reconciling.trackerMappings.setStage({ ...row, values: ['wip'] });
    const epic = { externalId: 'E1', scopeKey: 'github:acme', labels: ['wip'] };
    reconciling.tracker.snapshot = {
      ...ObjectivesFixtures.snapshot(),
      epics: [ObjectivesFixtures.epic(epic)],
      tickets: [],
    };

    await reconciling.sync();

    expect(reconciling.stored()?.records.epics).toMatchObject([
      { stage: 'review' },
    ]);
  });
});

describe('TrackedObjectiveReconcile Projects tokens', () => {
  it('reads a personal account with its owner’s Projects token and never opens one for an organisation', async () => {
    const reconciling = Reconciling.personal('ghp_fake_projects_token');

    expect(await reconciling.sync()).toEqual({
      status: 'synced',
      workspaceId: foundingWorkspaceId,
    });
    expect(reconciling.tracker.queries).toEqual([
      {
        installationId: '42',
        account: { login: 'ada', kind: 'user' },
        projectsToken: 'ghp_fake_projects_token',
        projectIds: ['PVT_launch'],
      },
    ]);

    const organisation = new Reconciling({
      tokens: new Map([[ownedId, 'ghp_fake_projects_token']]),
    });
    await organisation.sync();
    expect(organisation.tokens.opened).toEqual([]);
  });

  it('records that a rejected Projects token needs replacing, keeps the last rows, and keeps the token', async () => {
    const reconciling = Reconciling.personal('ghp_fake_projects_token');
    await reconciling.sync();
    reconciling.tracker.failure = new ProjectsTokenRejectedError({
      provider: 'github',
    });

    expect(await reconciling.sync()).toMatchObject({ status: 'failed' });
    expect(reconciling.stored()).toMatchObject({
      lastError:
        'Your Projects token was rejected; add a new one in Settings › GitHub',
      lastSyncedAt: fixedNow,
    });
    expect(reconciling.stored()?.records.epics).toHaveLength(3);
  });

  it('records that a stored token that no longer opens needs replacing, without reading', async () => {
    const reconciling = Reconciling.personal();

    expect(await reconciling.sync()).toMatchObject({ status: 'failed' });
    expect(reconciling.tracker.queries).toEqual([]);
    expect(reconciling.stored()?.lastError).toMatch(
      /add a new one in Settings/u,
    );
  });
});

describe('TrackedObjectiveReconcile unreadable connections', () => {
  it('records a suspended installation without reading it', async () => {
    const reconciling = new Reconciling({
      target: ObjectivesFixtures.target({ suspended: true }),
    });

    await reconciling.sync();

    expect(reconciling.tracker.queries).toEqual([]);
    expect(reconciling.stored()?.lastError).toMatch(/suspended/u);
  });

  it('skips a connection no registered tracker reads', async () => {
    const reconciling = new Reconciling({
      target: ObjectivesFixtures.target({ provider: 'jira' }),
    });

    expect(await reconciling.sync()).toEqual({ status: 'skipped' });
    expect(
      await reconciling.reconcile.connectionIdsOf({
        workspaceId: foundingWorkspaceId,
      }),
    ).toEqual([]);
  });
});

const budgetBack = new Date('2026-11-26T13:05:00.000Z');
const message =
  'GitHub’s rate limit for this connection is used up; Dash reads again after 13:05 UTC.';

describe('TrackedObjectiveReconcile rate limit', () => {
  it('records the rate limit with the reset time when the tracker is refused, and keeps the last good rows', async () => {
    const reconciling = new Reconciling();
    await reconciling.sync();
    reconciling.tracker.failure = new TrackerRateLimitedError({
      provider: 'github',
      resetAt: budgetBack,
    });

    expect(await reconciling.sync()).toMatchObject({ status: 'failed' });
    expect(reconciling.stored()).toMatchObject({
      lastError: message,
      rateLimitedUntil: budgetBack,
      lastSyncedAt: fixedNow,
    });
    expect(reconciling.stored()?.records.epics).toHaveLength(3);
  });

  it('never shows the provider’s own words for a rate limit', async () => {
    const reconciling = new Reconciling();
    reconciling.tracker.failure = new TrackerRateLimitedError({
      provider: 'github',
      resetAt: budgetBack,
      cause: new Error('API rate limit exceeded for installation ID 186595772'),
    });

    await reconciling.sync();

    expect(reconciling.stored()?.lastError).not.toMatch(/186595772/u);
  });

  it('reads nothing before the reset time, and reads again once it has passed', async () => {
    const reconciling = new Reconciling();
    reconciling.tracker.failure = new TrackerRateLimitedError({
      provider: 'github',
      resetAt: budgetBack,
    });
    await reconciling.sync();
    reconciling.tracker.failure = null;

    expect(await reconciling.sync()).toEqual({ status: 'skipped' });
    expect(reconciling.tracker.queries).toHaveLength(1);
    expect(reconciling.stored()?.lastError).toBe(message);

    vi.setSystemTime(new Date(budgetBack.getTime() + 1));

    expect(await reconciling.sync()).toEqual({
      status: 'synced',
      workspaceId: foundingWorkspaceId,
    });
    expect(reconciling.tracker.queries).toHaveLength(2);
    expect(reconciling.stored()).toMatchObject({
      lastError: null,
      rateLimitedUntil: null,
    });
  });
});

describe('TrackedObjectiveReconcile spent budget', () => {
  it('stores a read that left the budget nearly spent, then pauses the connection until the reset', async () => {
    const reconciling = new Reconciling();
    reconciling.tracker.snapshot = {
      ...ObjectivesFixtures.snapshot(),
      cost: { points: 40, remaining: 450, resetAt: budgetBack.toISOString() },
      readAgainAfter: budgetBack.toISOString(),
    };

    expect(await reconciling.sync()).toEqual({
      status: 'synced',
      workspaceId: foundingWorkspaceId,
    });
    expect(reconciling.stored()).toMatchObject({
      lastError: message,
      rateLimitedUntil: budgetBack,
      lastSyncedAt: fixedNow,
    });
    expect(reconciling.stored()?.records.epics).toHaveLength(3);
    expect(await reconciling.sync()).toEqual({ status: 'skipped' });
    expect(reconciling.tracker.queries).toHaveLength(1);
  });

  it('clears the pause when a later failure is not a rate limit', async () => {
    const reconciling = new Reconciling();
    await reconciling.records.recordFailure({
      connectionId: ownedId,
      error: message,
      attemptedAt: new Date(fixedNow.getTime() - 3_600_000),
      rateLimitedUntil: new Date(fixedNow.getTime() - 1000),
    });
    reconciling.tracker.failure = new Error('boom');

    await reconciling.sync();

    expect(reconciling.stored()?.rateLimitedUntil).toBeNull();
  });
});

describe('TrackedObjectiveReconcile connection lookups', () => {
  it('knows when the connection was last read, and that it never was', async () => {
    const reconciling = new Reconciling();
    expect(
      await reconciling.reconcile.lastAttemptedAt({ connectionId: ownedId }),
    ).toBeNull();

    await reconciling.sync();

    expect(
      await reconciling.reconcile.lastAttemptedAt({ connectionId: ownedId }),
    ).toEqual(fixedNow);
  });

  it('finds the connection of a reinstated installation only for a provider it reads', async () => {
    const { reconcile } = new Reconciling();

    expect(
      await Promise.all([
        reconcile.connectionIdOf({ provider: 'github', installationId: '42' }),
        reconcile.connectionIdOf({ provider: 'github', installationId: '7' }),
        reconcile.connectionIdOf({ provider: 'jira', installationId: '42' }),
      ]),
    ).toEqual([ownedId, null, null]);
  });
});
