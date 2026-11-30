import {
  ProjectsTokenRejectedError,
  TrackerAccountUnsupportedError,
} from '@dash/integrations-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ObjectiveSyncTarget } from '#src/objectives/contracts/objective-records.ts';
import {
  adaId,
  FakeTaskTracker,
  fixedNow,
  ObjectivesFixtures,
  ownedId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { InMemoryObjectiveRecords } from '#src/objectives/__tests__/support/in-memory-objectives.ts';
import { RecordingObjectiveAttention } from '#src/objectives/__tests__/support/recording-objective-attention.ts';
import { TrackedObjectiveReconcile } from '#src/objectives/services/objective-reconcile/objective-reconcile.ts';

class HeldProjectsTokens {
  readonly opened: string[] = [];

  private readonly tokens: ReadonlyMap<string, string>;

  constructor(tokens: ReadonlyMap<string, string>) {
    this.tokens = tokens;
  }

  async open(props: { connectionId: string }): Promise<string | null> {
    this.opened.push(props.connectionId);
    return this.tokens.get(props.connectionId) ?? null;
  }
}

class Reconciling {
  readonly tracker = new FakeTaskTracker();
  readonly records = new InMemoryObjectiveRecords();
  readonly attention = new RecordingObjectiveAttention();
  readonly tokens: HeldProjectsTokens;
  readonly reconcile: TrackedObjectiveReconcile;

  constructor(
    props: {
      target?: ObjectiveSyncTarget;
      tokens?: ReadonlyMap<string, string>;
    } = {},
  ) {
    this.tokens = new HeldProjectsTokens(props.tokens ?? new Map());
    this.reconcile = new TrackedObjectiveReconcile({
      trackers: [{ provider: 'github', tracker: this.tracker }],
      reader: this.records,
      writer: this.records,
      attention: this.attention,
      projectsTokens: this.tokens,
    });
    this.records.add(props.target ?? ObjectivesFixtures.target());
  }

  async sync() {
    return this.reconcile.syncConnection({ connectionId: ownedId });
  }

  stored() {
    return this.records.syncs.get(ownedId);
  }

  /** Ada's personal account, which holds `token` when one is given. */
  static personal(token?: string): Reconciling {
    return new Reconciling({
      target: ObjectivesFixtures.target({
        account: { login: 'ada', kind: 'user' },
      }),
      tokens: token === undefined ? new Map() : new Map([[ownedId, token]]),
    });
  }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: fixedNow });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('TrackedObjectiveReconcile', () => {
  it('reads the connection’s installation and account and stores what it found', async () => {
    const reconciling = new Reconciling();

    expect(await reconciling.sync()).toEqual({ status: 'synced' });
    expect(reconciling.tracker.queries).toEqual([
      {
        installationId: '42',
        account: { login: 'acme', kind: 'organization' },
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

describe('TrackedObjectiveReconcile Projects tokens', () => {
  it('reads a personal account with its owner’s Projects token and never opens one for an organisation', async () => {
    const reconciling = Reconciling.personal('ghp_fake_projects_token');

    expect(await reconciling.sync()).toEqual({ status: 'synced' });
    expect(reconciling.tracker.queries).toEqual([
      {
        installationId: '42',
        account: { login: 'ada', kind: 'user' },
        projectsToken: 'ghp_fake_projects_token',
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
      await reconciling.reconcile.connectionIdsOf({ userId: adaId }),
    ).toEqual([]);
  });
});

describe('TrackedObjectiveReconcile reinstated installations', () => {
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

describe('TrackedObjectiveReconcile attention', () => {
  it('raises attention for each orphaned overlay and clears it for each restored one', async () => {
    const reconciling = new Reconciling();
    reconciling.records.orphaned = [
      { userId: adaId, nodeId: 'PVT_docs', title: 'Docs' },
    ];
    reconciling.records.restored = [{ userId: adaId, nodeId: 'PVT_launch' }];

    await reconciling.sync();

    expect(reconciling.attention.raised).toEqual([
      { userId: adaId, nodeId: 'PVT_docs', title: 'Docs' },
    ]);
    expect(reconciling.attention.cleared).toEqual([
      { userId: adaId, nodeId: 'PVT_launch' },
    ]);
  });

  it('stays synced when raising attention fails, and records no error', async () => {
    const reconciling = new Reconciling();
    reconciling.records.orphaned = [
      { userId: adaId, nodeId: 'PVT_docs', title: 'Docs' },
    ];
    reconciling.records.restored = [{ userId: adaId, nodeId: 'PVT_launch' }];
    reconciling.attention.failNext = new Error('needs you is down');

    const outcome = await reconciling.sync();

    expect(outcome).toEqual({ status: 'synced' });
    expect(reconciling.stored()?.lastError).toBeNull();
    expect(reconciling.attention.cleared).toEqual([
      { userId: adaId, nodeId: 'PVT_launch' },
    ]);
  });
});
