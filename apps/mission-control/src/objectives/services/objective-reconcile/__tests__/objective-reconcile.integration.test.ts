import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { launchProject } from '#src/connections/__tests__/support/github-project-follow-support.ts';
import {
  fixedNow,
  ObjectivesFixtures,
  ownedId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { Reconciling } from '#src/objectives/__tests__/support/reconciling.ts';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: fixedNow });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('Objective reads of followed GitHub Projects', () => {
  it('reads exactly the followed Projects when the connection follows any', async () => {
    const reconciling = new Reconciling();
    await reconciling.follows.follow({
      connectionId: ownedId,
      project: { ...launchProject, id: 'PVT_99' },
    });
    await reconciling.follows.follow({
      connectionId: ownedId,
      project: launchProject,
    });

    expect(await reconciling.sync()).toEqual({ status: 'synced' });
    expect(reconciling.tracker.queries).toEqual([
      {
        installationId: '42',
        account: { login: 'acme', kind: 'organization' },
        projectIds: ['PVT_99', 'PVT_launch'],
      },
    ]);
  });

  it('asks for no particular Projects when the connection follows none, as before follows existed', async () => {
    const reconciling = new Reconciling();

    await reconciling.sync();

    expect(reconciling.tracker.queries[0]).not.toHaveProperty('projectIds');
  });

  it('asks for no particular Projects again once the last one is unfollowed', async () => {
    const reconciling = new Reconciling();
    await reconciling.follows.follow({
      connectionId: ownedId,
      project: launchProject,
    });
    await reconciling.follows.unfollow({
      connectionId: ownedId,
      projectId: launchProject.id,
    });

    await reconciling.sync();

    expect(reconciling.tracker.queries[0]).not.toHaveProperty('projectIds');
  });

  it('reads a personal account’s followed Projects with its token', async () => {
    const reconciling = new Reconciling({
      target: ObjectivesFixtures.target({
        account: { login: 'ada', kind: 'user' },
      }),
      tokens: new Map([[ownedId, 'ghp_token']]),
    });
    await reconciling.follows.follow({
      connectionId: ownedId,
      project: launchProject,
    });

    await reconciling.sync();

    expect(reconciling.tracker.queries[0]).toMatchObject({
      projectsToken: 'ghp_token',
      projectIds: ['PVT_launch'],
    });
  });
});
