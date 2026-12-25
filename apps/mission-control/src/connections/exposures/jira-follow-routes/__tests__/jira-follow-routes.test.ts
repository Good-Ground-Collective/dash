import { SiteUnavailableError } from '@dash/integrations-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  adaId,
  ConnectionsHarness,
  graceId,
} from '#src/connections/__tests__/support/connections-harness.ts';
import {
  acmeEpic,
  FakeFollowableWorkSearch,
  novaIdea,
} from '#src/connections/__tests__/support/jira-follow-support.ts';
import {
  fakeJiraEmail,
  fakeJiraSite,
  fakeJiraToken,
} from '#src/connections/__tests__/support/jira-site-support.ts';

const running: ConnectionsHarness[] = [];

type App = Awaited<ReturnType<ConnectionsHarness['start']>>;

class Follows {
  static async started() {
    const harness = new ConnectionsHarness();
    running.push(harness);
    const app = await harness.start();
    const added = await app.inject({
      method: 'POST',
      url: '/api/jira/sites',
      headers: ConnectionsHarness.cookie(adaId),
      payload: {
        site: fakeJiraSite,
        email: fakeJiraEmail,
        token: fakeJiraToken,
      },
    });
    return { harness, app, siteId: added.json<{ id: string }>().id };
  }

  static url(siteId: string, path: string): string {
    return `/api/jira/sites/${siteId}/${path}`;
  }

  static follow(props: {
    app: App;
    siteId: string;
    userId?: string;
    payload?: object;
  }) {
    return props.app.inject({
      method: 'POST',
      url: Follows.url(props.siteId, 'follows'),
      headers: ConnectionsHarness.cookie(props.userId ?? adaId),
      payload: props.payload ?? novaIdea,
    });
  }

  static list(props: { app: App; siteId: string; userId?: string }) {
    return props.app.inject({
      url: Follows.url(props.siteId, 'follows'),
      headers: ConnectionsHarness.cookie(props.userId ?? adaId),
    });
  }

  static search(props: {
    app: App;
    siteId: string;
    q: string;
    userId?: string;
  }) {
    return props.app.inject({
      url: Follows.url(
        props.siteId,
        `follow-search?q=${encodeURIComponent(props.q)}`,
      ),
      headers: ConnectionsHarness.cookie(props.userId ?? adaId),
    });
  }
}

beforeEach(() => {
  ConnectionsHarness.freezeClock();
});

afterEach(async () => {
  vi.useRealTimers();
  await Promise.all(running.splice(0).map(async (harness) => harness.stop()));
});

describe('jira follow routes', () => {
  it('need a signed-in person', async () => {
    const { app, siteId } = await Follows.started();

    const responses = await Promise.all([
      app.inject({ url: Follows.url(siteId, 'follows') }),
      app.inject({ url: Follows.url(siteId, 'follow-search?q=nova') }),
      app.inject({
        method: 'POST',
        url: Follows.url(siteId, 'follows'),
        payload: novaIdea,
      }),
      app.inject({
        method: 'DELETE',
        url: Follows.url(siteId, 'follows/NOVA-1'),
      }),
    ]);

    expect(responses.map(({ statusCode }) => statusCode)).toEqual([
      401, 401, 401, 401,
    ]);
  });

  it('list nothing followed before a choice is made', async () => {
    const { app, siteId } = await Follows.started();

    const response = await Follows.list({ app, siteId });

    expect(response.json()).toEqual({ follows: [] });
  });

  it('follow and unfollow, answering what is followed afterwards, and keep the choice for the next read', async () => {
    const { app, siteId } = await Follows.started();

    const first = await Follows.follow({ app, siteId });
    const second = await Follows.follow({ app, siteId, payload: acmeEpic });
    const listed = await Follows.list({ app, siteId });
    const removed = await app.inject({
      method: 'DELETE',
      url: Follows.url(siteId, 'follows/NOVA-1'),
      headers: ConnectionsHarness.cookie(adaId),
    });

    expect(first.statusCode).toBe(201);
    expect(first.json()).toEqual({ follows: [novaIdea] });
    expect(second.json()).toEqual({ follows: [novaIdea, acmeEpic] });
    expect(listed.json()).toEqual({ follows: [novaIdea, acmeEpic] });
    expect(removed.statusCode).toBe(200);
    expect(removed.json()).toEqual({ follows: [acmeEpic] });
  });

  it('following again changes nothing but the summary', async () => {
    const { app, siteId } = await Follows.started();
    await Follows.follow({ app, siteId });

    const again = await Follows.follow({
      app,
      siteId,
      payload: { ...novaIdea, summary: 'Faster first run' },
    });

    expect(again.json()).toEqual({
      follows: [{ ...novaIdea, summary: 'Faster first run' }],
    });
  });
});

describe('jira follow routes telling listeners', () => {
  it('tell the listeners the site changed after every follow and unfollow, and survive a listener failing', async () => {
    const { app, harness, siteId } = await Follows.started();
    harness.followListener.failing = true;

    const followed = await Follows.follow({ app, siteId });
    const removed = await app.inject({
      method: 'DELETE',
      url: Follows.url(siteId, 'follows/NOVA-1'),
      headers: ConnectionsHarness.cookie(adaId),
    });

    expect(followed.statusCode).toBe(201);
    expect(removed.statusCode).toBe(200);
    expect(harness.followListener.changed).toEqual([siteId, siteId]);
  });
});

describe('jira follow routes refusing', () => {
  it('refuse a body that is not an idea or epic with a key and a summary', async () => {
    const { app, siteId, harness } = await Follows.started();

    const responses = await Promise.all([
      Follows.follow({ app, siteId, payload: { ...novaIdea, key: 'nova-1' } }),
      Follows.follow({ app, siteId, payload: { ...novaIdea, kind: 'task' } }),
      Follows.follow({ app, siteId, payload: { ...novaIdea, summary: ' ' } }),
    ]);

    expect(responses.map(({ statusCode }) => statusCode)).toEqual([
      400, 400, 400,
    ]);
    expect(harness.jiraFollowRows.rows.size).toBe(0);
    expect(harness.followListener.changed).toEqual([]);
  });
});

describe('jira follow routes between workspaces', () => {
  it('answer 404 to another workspace for every route, and change nothing', async () => {
    const { app, harness, siteId } = await Follows.started();
    await Follows.follow({ app, siteId });

    const responses = await Promise.all([
      Follows.list({ app, siteId, userId: graceId }),
      Follows.search({ app, siteId, q: 'nova', userId: graceId }),
      Follows.follow({ app, siteId, userId: graceId, payload: acmeEpic }),
      app.inject({
        method: 'DELETE',
        url: Follows.url(siteId, 'follows/NOVA-1'),
        headers: ConnectionsHarness.cookie(graceId),
      }),
    ]);

    expect(responses.map(({ statusCode }) => statusCode)).toEqual([
      404, 404, 404, 404,
    ]);
    expect(responses[0]?.json()).toMatchObject({ code: 'JIRA_SITE_NOT_FOUND' });
    expect(harness.jiraFollowRows.rows.get(siteId)).toEqual([novaIdea]);
    expect(harness.followableWorkSearch.searched).toEqual([]);
    expect(harness.followListener.changed).toEqual([siteId]);
  });

  it('answer 404 for a site that does not exist', async () => {
    const { app } = await Follows.started();

    const response = await Follows.list({ app, siteId: crypto.randomUUID() });

    expect(response.statusCode).toBe(404);
  });
});

describe('jira follow routes searching', () => {
  it('find ideas and epics with the site’s own credentials and never show the token', async () => {
    const { app, harness, siteId } = await Follows.started();

    const response = await Follows.search({ app, siteId, q: 'onboarding' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ matches: [novaIdea] });
    expect(harness.followableWorkSearch.searched).toEqual([
      {
        site: fakeJiraSite,
        email: fakeJiraEmail,
        token: fakeJiraToken,
        text: 'onboarding',
      },
    ]);
    expect(response.body).not.toContain(fakeJiraToken);
  });

  it('never answer more than 50 matches', async () => {
    const { app, harness, siteId } = await Follows.started();
    harness.followableWorkSearch.works = Array.from(
      { length: 120 },
      (_, index) => ({
        key: `ACME-${String(index + 1)}`,
        summary: 'Shared words',
        kind: 'epic' as const,
      }),
    );

    const response = await Follows.search({ app, siteId, q: 'shared' });

    expect(response.statusCode).toBe(200);
    expect(response.json<{ matches: unknown[] }>().matches).toHaveLength(50);
  });

  it('refuse a search shorter than two characters before asking Atlassian', async () => {
    const { app, harness, siteId } = await Follows.started();

    const response = await Follows.search({ app, siteId, q: ' n ' });

    expect(response.statusCode).toBe(400);
    expect(harness.followableWorkSearch.searched).toEqual([]);
  });

  it('answer 422 with a message when Atlassian rejects the token', async () => {
    const { app, harness, siteId } = await Follows.started();
    harness.followableWorkSearch.failure =
      FakeFollowableWorkSearch.rejected(fakeJiraSite);

    const response = await Follows.search({ app, siteId, q: 'nova' });

    expect(response.statusCode).toBe(422);
    expect(response.json()).toMatchObject({
      code: 'JIRA_SITE_REFUSED',
      message: expect.stringContaining(fakeJiraSite),
    });
  });

  it('answer 502 when Atlassian gives no usable answer', async () => {
    const { app, harness, siteId } = await Follows.started();
    harness.followableWorkSearch.failure = new SiteUnavailableError({
      provider: 'jira',
      site: fakeJiraSite,
    });

    const response = await Follows.search({ app, siteId, q: 'nova' });

    expect(response.statusCode).toBe(502);
    expect(response.json()).toMatchObject({ code: 'JIRA_SITE_UNAVAILABLE' });
  });
});
