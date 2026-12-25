import { TrackerRateLimitedError } from '@dash/integrations-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { launchProject } from '#src/connections/__tests__/support/github-project-follow-support.ts';
import {
  JiraReconciling,
  jiraSiteId,
} from '#src/objectives/__tests__/support/jira-reconciling.ts';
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

describe('Objective reads of followed GitHub Projects', () => {
  it('reads exactly the followed Projects when the connection follows any', async () => {
    const reconciling = new Reconciling({ follows: [] });
    await reconciling.follows.follow({
      connectionId: ownedId,
      project: { ...launchProject, id: 'PVT_99' },
    });
    await reconciling.follows.follow({
      connectionId: ownedId,
      project: launchProject,
    });

    expect(await reconciling.sync()).toEqual({
      status: 'synced',
      workspaceId: foundingWorkspaceId,
    });
    expect(reconciling.tracker.queries).toEqual([
      {
        installationId: '42',
        account: { login: 'acme', kind: 'organization' },
        projectIds: ['PVT_99', 'PVT_launch'],
      },
    ]);
  });

  it('reads nothing when the connection follows none, without minting a token or calling GitHub', async () => {
    const reconciling = new Reconciling({ follows: [] });

    expect(await reconciling.sync()).toEqual({
      status: 'synced',
      workspaceId: foundingWorkspaceId,
    });

    expect(reconciling.tracker.queries).toEqual([]);
    expect(reconciling.tokens.opened).toEqual([]);
  });

  it('reads nothing again once the last one is unfollowed', async () => {
    const reconciling = new Reconciling({ follows: [launchProject] });
    await reconciling.follows.unfollow({
      connectionId: ownedId,
      projectId: launchProject.id,
    });

    await reconciling.sync();

    expect(reconciling.tracker.queries).toEqual([]);
  });

  it('reads a personal account’s followed Projects with its token', async () => {
    const reconciling = new Reconciling({
      target: ObjectivesFixtures.target({
        account: { login: 'ada', kind: 'user' },
      }),
      tokens: new Map([[ownedId, 'ghp_token']]),
    });

    await reconciling.sync();

    expect(reconciling.tracker.queries[0]).toMatchObject({
      projectsToken: 'ghp_token',
      projectIds: ['PVT_launch'],
    });
  });
});

const resetAt = new Date('2026-11-26T12:30:00.000Z');

describe('Objectives reconcile of a Jira site', () => {
  it('reads the followed keys with the site’s credentials and stores the followed work, including an epic in no idea', async () => {
    const jira = new JiraReconciling();

    expect(await jira.sync()).toEqual({
      status: 'synced',
      workspaceId: foundingWorkspaceId,
    });
    expect(jira.tracker.reads).toEqual([
      {
        site: 'acme.atlassian.net',
        email: 'ada@example.com',
        token: 'synthetic-token',
        followedKeys: ['IDEA-1', 'DL-12'],
        fieldMapping: { bySpace: {} },
      },
    ]);
    expect(jira.stored()?.records.initiatives.map(({ url }) => url)).toEqual([
      'https://acme.atlassian.net/browse/IDEA-1',
    ]);
    expect(jira.stored()?.records.epics.map(({ url }) => url)).toEqual([
      'https://acme.atlassian.net/browse/DL-11',
      'https://acme.atlassian.net/browse/DL-12',
    ]);
  });

  it('keeps the followed keys Jira could not find on the connection', async () => {
    const jira = new JiraReconciling();

    await jira.sync();

    expect(jira.stored()).toMatchObject({
      droppedKeys: ['DL-99'],
      lastError: null,
    });
  });

  it('keeps the last good rows and names Jira when it refuses the credentials', async () => {
    const jira = new JiraReconciling();
    await jira.sync();
    jira.tracker.failure = Object.assign(new Error('secret detail'), {
      status: 401,
    });

    expect(await jira.sync()).toMatchObject({ status: 'failed' });
    expect(jira.stored()).toMatchObject({
      lastError:
        'Jira refused the stored credentials; add the site again in Settings.',
      lastSyncedAt: fixedNow,
      droppedKeys: ['DL-99'],
    });
    expect(jira.stored()?.records.epics).toHaveLength(2);
  });

  it('tells a person whose stored token no longer opens to add the site again, and reads nothing', async () => {
    const jira = new JiraReconciling({ credentialsOpen: false });

    expect(await jira.sync()).toMatchObject({ status: 'failed' });
    expect(jira.tracker.reads).toEqual([]);
    expect(jira.stored()?.lastError).toBe(
      'Dash can’t read this Jira site’s stored token any more; add the site again in Settings.',
    );
  });
});

describe('Objectives reconcile of a Jira site and its rate limit', () => {
  it('pauses the connection until Retry-After when Jira rate limits it, naming the reset time', async () => {
    const jira = new JiraReconciling();
    await jira.sync();
    jira.tracker.failure = new TrackerRateLimitedError({
      provider: 'jira',
      resetAt,
    });

    expect(await jira.sync()).toMatchObject({ status: 'failed' });
    jira.tracker.failure = null;

    expect(jira.stored()?.lastError).toBe(
      'Jira’s rate limit for this connection is used up; Dash reads again after 12:30 UTC.',
    );
    expect(await jira.pauses.pausedUntil({ connectionId: jiraSiteId })).toEqual(
      resetAt,
    );
    expect(await jira.sync()).toEqual({ status: 'skipped' });
    expect(jira.tracker.reads).toHaveLength(2);
    expect(jira.stored()?.records.epics).toHaveLength(2);
  });

  it('is held back by a rate limit another read of the same site hit, and reads again once it passes', async () => {
    const jira = new JiraReconciling();
    await jira.pauses.pause({ connectionId: jiraSiteId, until: resetAt });

    expect(await jira.sync()).toEqual({ status: 'skipped' });
    expect(jira.tracker.reads).toEqual([]);

    vi.setSystemTime(new Date(resetAt.getTime() + 1));

    expect(await jira.sync()).toEqual({
      status: 'synced',
      workspaceId: foundingWorkspaceId,
    });
  });
});
