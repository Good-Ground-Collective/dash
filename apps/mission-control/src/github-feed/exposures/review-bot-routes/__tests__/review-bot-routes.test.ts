import { afterEach, describe, expect, it } from 'vitest';

import {
  adaId,
  GithubFeedFixtures,
  graceId,
  graceWorkspaceId,
  guestId,
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubFeedHarness } from '#src/github-feed/__tests__/support/github-feed-harness.ts';
import { ServedGithubFeed } from '#src/github-feed/__tests__/support/served-github-feed.ts';

const unknownId = '10000000-0000-4000-8000-0000000000ff';
const otherId = '10000000-0000-4000-8000-000000000003';

class ReviewBots {
  static url(connectionId: string) {
    return `/integrations/github/connections/${connectionId}/review-bots`;
  }

  static async get(props: {
    harness: GithubFeedHarness;
    connectionId: string;
    userId?: string;
  }) {
    const app = await props.harness.start();
    return app.inject({
      method: 'GET',
      url: ReviewBots.url(props.connectionId),
      headers: ReviewBots.headers(props.userId),
    });
  }

  static async put(props: {
    harness: GithubFeedHarness;
    connectionId: string;
    userId?: string;
    payload: object;
  }) {
    const app = await props.harness.start();
    return app.inject({
      method: 'PUT',
      url: ReviewBots.url(props.connectionId),
      headers: ReviewBots.headers(props.userId),
      payload: props.payload,
    });
  }

  /** Ada with an owned acme connection and a guest connection, and Grace with one of her own. */
  static async harness(): Promise<GithubFeedHarness> {
    const harness = await new GithubFeedHarness().link({
      userId: adaId,
      login: 'ada',
    });
    ServedGithubFeed.track(harness);
    harness.records.add(GithubFeedFixtures.target());
    harness.records.add(
      GithubFeedFixtures.target({
        connectionId: guestId,
        kind: 'guest',
        installationId: null,
      }),
    );
    harness.records.add(
      GithubFeedFixtures.target({
        connectionId: otherId,
        connectedBy: graceId,
        workspaceId: graceWorkspaceId,
      }),
    );
    return harness;
  }

  private static headers(userId: string | undefined) {
    return userId === undefined ? {} : GithubFeedHarness.cookie(userId);
  }
}

afterEach(async () => {
  await ServedGithubFeed.stopAll();
});

describe('review bot routes need a signed-in person', () => {
  it.each(['GET', 'PUT'] as const)('%s', async (method) => {
    const harness = await ReviewBots.harness();

    const response =
      method === 'GET'
        ? await ReviewBots.get({ harness, connectionId: ownedId })
        : await ReviewBots.put({
            harness,
            connectionId: ownedId,
            payload: { logins: [] },
          });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({ code: 'SIGN_IN_REQUIRED' });
  });
});

describe('GET /integrations/github/connections/:connectionId/review-bots', () => {
  it('reads the seed default for a connection with no list of its own', async () => {
    const harness = await ReviewBots.harness();

    const response = await ReviewBots.get({
      harness,
      connectionId: ownedId,
      userId: adaId,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      logins: ['ggc-flight-rules-review'],
      saved: false,
    });
  });

  it('reads the list of a guest connection the same way', async () => {
    const harness = await ReviewBots.harness();
    await ReviewBots.put({
      harness,
      connectionId: guestId,
      userId: adaId,
      payload: { logins: ['octo-review-bot'] },
    });

    const response = await ReviewBots.get({
      harness,
      connectionId: guestId,
      userId: adaId,
    });

    expect(response.json()).toEqual({
      logins: ['octo-review-bot'],
      saved: true,
    });
  });

  it.each([
    ['one another person made', otherId],
    ['that does not exist', unknownId],
  ])(
    'answers the same 404 for a connection %s',
    async (_name, connectionId) => {
      const harness = await ReviewBots.harness();

      const response = await ReviewBots.get({
        harness,
        connectionId,
        userId: adaId,
      });

      expect(response.statusCode).toBe(404);
      expect(response.json()).toMatchObject({ code: 'CONNECTION_NOT_FOUND' });
    },
  );
});

describe('PUT /integrations/github/connections/:connectionId/review-bots', () => {
  it('normalises and de-duplicates the logins it saves', async () => {
    const harness = await ReviewBots.harness();

    const response = await ReviewBots.put({
      harness,
      connectionId: ownedId,
      userId: adaId,
      payload: {
        logins: [' Acme-Review-Bot[bot] ', 'acme-review-bot', 'octo-bot'],
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      logins: ['acme-review-bot', 'octo-bot'],
      saved: true,
    });
    expect(
      (await harness.reviewBots.listsFor({ connectionIds: [ownedId] })).get(
        ownedId,
      ),
    ).toEqual(['acme-review-bot', 'octo-bot']);
  });

  it('allows an empty list, which means no bot verdicts rather than the seed default', async () => {
    const harness = await ReviewBots.harness();
    await ReviewBots.put({
      harness,
      connectionId: ownedId,
      userId: adaId,
      payload: { logins: [] },
    });

    const response = await ReviewBots.get({
      harness,
      connectionId: ownedId,
      userId: adaId,
    });

    expect(response.json()).toEqual({ logins: [], saved: true });
  });
});

describe('PUT review bots refusals', () => {
  it.each([
    ['an empty login', ['']],
    ['only a suffix', ['[bot]']],
    ['a login with a space', ['acme review']],
    ['a login that starts with a hyphen', ['-acme']],
    ['a login with a double hyphen', ['acme--bot']],
    ['a login over 39 characters', ['a'.repeat(40)]],
  ])('refuses %s', async (_name, logins) => {
    const harness = await ReviewBots.harness();

    const response = await ReviewBots.put({
      harness,
      connectionId: ownedId,
      userId: adaId,
      payload: { logins },
    });

    expect(response.statusCode).toBe(400);
    expect(
      (await harness.reviewBots.listsFor({ connectionIds: [ownedId] })).size,
    ).toBe(0);
  });

  it.each([
    ['one another person made', otherId],
    ['that does not exist', unknownId],
  ])('changes nothing for a connection %s', async (_name, connectionId) => {
    const harness = await ReviewBots.harness();

    const response = await ReviewBots.put({
      harness,
      connectionId,
      userId: adaId,
      payload: { logins: ['acme-review-bot'] },
    });

    expect(response.statusCode).toBe(404);
    expect(
      (await harness.reviewBots.listsFor({ connectionIds: [connectionId] }))
        .size,
    ).toBe(0);
  });
});

describe('the feed after the list changes', () => {
  it('shows the verdict of a newly listed bot on the next read, with no resync', async () => {
    const harness = await ServedGithubFeed.synced();
    await ServedGithubFeed.reread(harness, {
      reviewRequests: [
        GithubFeedFixtures.pullRequest({
          number: 1,
          latestReviews: [
            {
              login: 'acme-review-bot[bot]',
              bot: true,
              state: 'APPROVED',
              commitSha: 'sha1',
              submittedAt: '2026-11-26T11:00:00Z',
            },
          ],
        }),
      ],
    });
    const before = await ServedGithubFeed.feedOf(harness, adaId);
    const reads = harness.feed.queries.length;

    await ReviewBots.put({
      harness,
      connectionId: ownedId,
      userId: adaId,
      payload: { logins: ['Acme-Review-Bot'] },
    });
    const after = await ServedGithubFeed.feedOf(harness, adaId);

    expect(before.reviewRequests[0]?.botReview).toBeNull();
    expect(after.reviewRequests[0]?.botReview).toEqual({
      state: 'approved',
      submittedAt: '2026-11-26T11:00:00.000Z',
      current: true,
    });
    expect(harness.feed.queries).toHaveLength(reads);
  });
});
