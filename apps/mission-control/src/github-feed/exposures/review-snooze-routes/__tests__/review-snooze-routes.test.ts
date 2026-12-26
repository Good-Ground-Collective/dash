import { afterEach, describe, expect, it } from 'vitest';

import {
  adaId,
  GithubFeedFixtures,
  graceId,
  graceWorkspaceId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { GithubFeedHarness } from '#src/github-feed/__tests__/support/github-feed-harness.ts';
import { ServedGithubFeed } from '#src/github-feed/__tests__/support/served-github-feed.ts';

const url = '/integrations/github/review-requests/PR_1/snooze';
const sha = 'a'.repeat(40);
const until = '2099-01-01T09:00:00.000Z';

class Snoozing {
  static headers(props: { userId?: string; workspaceId?: string }) {
    const { userId, workspaceId = foundingWorkspaceId } = props;
    return userId === undefined
      ? {}
      : GithubFeedHarness.cookie(userId, workspaceId);
  }

  /** Ada's founding workspace holding `PR_1`, which Grace is a member of too, with what reading it published forgotten. */
  static async harness(): Promise<GithubFeedHarness> {
    const harness = await ServedGithubFeed.synced();
    harness.join({
      userId: graceId,
      workspaceId: foundingWorkspaceId,
      role: 'member',
    });
    harness.published.length = 0;
    return harness;
  }

  static async put(props: {
    harness: GithubFeedHarness;
    userId?: string;
    workspaceId?: string;
    payload?: object;
  }) {
    const app = await props.harness.start();
    return app.inject({
      method: 'PUT',
      url,
      headers: Snoozing.headers(props),
      payload: props.payload ?? { headSha: sha, until },
    });
  }

  static async delete(props: {
    harness: GithubFeedHarness;
    userId?: string;
    workspaceId?: string;
  }) {
    const app = await props.harness.start();
    return app.inject({
      method: 'DELETE',
      url,
      headers: Snoozing.headers(props),
    });
  }

  static async activeFor(harness: GithubFeedHarness, userId: string) {
    return harness.reviewSnoozes.activeFor({ userId, now: new Date() });
  }
}

afterEach(async () => {
  await ServedGithubFeed.stopAll();
});

describe('snoozing needs a signed-in person', () => {
  it.each(['PUT', 'DELETE'] as const)('%s', async (method) => {
    const harness = new GithubFeedHarness();
    ServedGithubFeed.track(harness);

    const response =
      method === 'PUT'
        ? await Snoozing.put({ harness })
        : await Snoozing.delete({ harness });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({ code: 'SIGN_IN_REQUIRED' });
    expect(harness.published).toEqual([]);
  });
});

describe('snoozing a review request', () => {
  it('stores the snooze and tells the person’s devices', async () => {
    const harness = await Snoozing.harness();

    const response = await Snoozing.put({ harness, userId: adaId });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      pullRequestId: 'PR_1',
      snoozedUntil: until,
    });
    expect(await Snoozing.activeFor(harness, adaId)).toEqual([
      { pullRequestId: 'PR_1', headSha: sha, until: new Date(until) },
    ]);
    expect(harness.published).toMatchObject([
      {
        type: 'github.review-request.snoozed',
        audience: { kind: 'person', userId: adaId },
        data: { pullRequestId: 'PR_1', snoozedUntil: until },
      },
    ]);
  });

  it('refuses an end that is not in the future', async () => {
    const harness = await Snoozing.harness();

    const response = await Snoozing.put({
      harness,
      userId: adaId,
      payload: { headSha: sha, until: '2000-01-01T00:00:00.000Z' },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ code: 'SNOOZE_IN_PAST' });
    expect(await Snoozing.activeFor(harness, adaId)).toEqual([]);
    expect(harness.published).toEqual([]);
  });
});

describe('snoozing with a head that is not a commit hash', () => {
  it.each([
    ['an over-long head', 'a'.repeat(65)],
    ['a head that is not hex', 'z'.repeat(40)],
    ['a 41-character head', 'a'.repeat(41)],
  ])('refuses %s', async (_name, headSha) => {
    const harness = await Snoozing.harness();

    const response = await Snoozing.put({
      harness,
      userId: adaId,
      payload: { headSha, until },
    });

    expect(response.statusCode).toBe(400);
    expect(await Snoozing.activeFor(harness, adaId)).toEqual([]);
  });

  it('accepts a 64-character head', async () => {
    const harness = await Snoozing.harness();

    const response = await Snoozing.put({
      harness,
      userId: adaId,
      payload: { headSha: 'b'.repeat(64), until },
    });

    expect(response.statusCode).toBe(200);
  });
});

describe('snoozing with a malformed body', () => {
  it('refuses a body without a head or a valid time', async () => {
    const harness = await Snoozing.harness();

    const response = await Snoozing.put({
      harness,
      userId: adaId,
      payload: { until: 'tomorrow' },
    });

    expect(response.statusCode).toBe(400);
  });
});

describe('unsnoozing a review request', () => {
  it('is idempotent, and tells the devices only when it removed a snooze', async () => {
    const harness = await Snoozing.harness();
    await Snoozing.put({ harness, userId: adaId });
    harness.published.length = 0;

    const first = await Snoozing.delete({ harness, userId: adaId });
    const second = await Snoozing.delete({ harness, userId: adaId });

    expect([first.statusCode, second.statusCode]).toEqual([200, 200]);
    expect(second.json()).toEqual({
      pullRequestId: 'PR_1',
      snoozedUntil: null,
    });
    expect(harness.published).toMatchObject([
      {
        type: 'github.review-request.snoozed',
        audience: { kind: 'person', userId: adaId },
        data: { pullRequestId: 'PR_1', snoozedUntil: null },
      },
    ]);
  });

  it('succeeds without publishing when nothing was snoozed', async () => {
    const harness = await Snoozing.harness();

    const response = await Snoozing.delete({ harness, userId: adaId });

    expect(response.statusCode).toBe(200);
    expect(harness.published).toEqual([]);
  });

  it('leaves another person’s snooze alone', async () => {
    const harness = await Snoozing.harness();
    await Snoozing.put({ harness, userId: graceId });

    await Snoozing.delete({ harness, userId: adaId });

    expect(await Snoozing.activeFor(harness, graceId)).toHaveLength(1);
  });
});

describe('snoozing a pull request only a suspended connection holds', () => {
  const suspended = async () => {
    const harness = await Snoozing.harness();
    harness.records.targets.splice(
      0,
      1,
      GithubFeedFixtures.target({ suspended: true }),
    );
    return harness;
  };

  it('stores the snooze', async () => {
    const harness = await suspended();

    const response = await Snoozing.put({ harness, userId: adaId });

    expect(response.statusCode).toBe(200);
    expect(await Snoozing.activeFor(harness, adaId)).toHaveLength(1);
  });

  it('removes the snooze', async () => {
    const harness = await Snoozing.harness();
    await Snoozing.put({ harness, userId: adaId });
    harness.records.targets.splice(
      0,
      1,
      GithubFeedFixtures.target({ suspended: true }),
    );

    const response = await Snoozing.delete({ harness, userId: adaId });

    expect(response.statusCode).toBe(200);
    expect(await Snoozing.activeFor(harness, adaId)).toEqual([]);
  });
});

describe('snoozing a pull request the active workspace doesn’t hold', () => {
  const elsewhere = { userId: adaId, workspaceId: graceWorkspaceId };
  const joinedElsewhere = async () => {
    const harness = await Snoozing.harness();
    harness.join({ ...elsewhere, role: 'member' });
    return harness;
  };

  it('answers not found and stores nothing', async () => {
    const harness = await joinedElsewhere();

    const response = await Snoozing.put({ harness, ...elsewhere });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ code: 'PULL_REQUEST_NOT_FOUND' });
    expect(await Snoozing.activeFor(harness, adaId)).toEqual([]);
    expect(harness.published).toEqual([]);
  });

  it('answers an unsnooze not found and keeps the snooze', async () => {
    const harness = await joinedElsewhere();
    await Snoozing.put({ harness, userId: adaId });
    harness.published.length = 0;

    const response = await Snoozing.delete({ harness, ...elsewhere });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ code: 'PULL_REQUEST_NOT_FOUND' });
    expect(await Snoozing.activeFor(harness, adaId)).toHaveLength(1);
    expect(harness.published).toEqual([]);
  });
});
