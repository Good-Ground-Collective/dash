import {
  SiteAccessDeniedError,
  SiteNotFoundError,
  SiteUnavailableError,
} from '@dash/integrations-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  adaId,
  ConnectionsHarness,
  graceId,
} from '#src/connections/__tests__/support/connections-harness.ts';
import {
  fakeJiraEmail,
  fakeJiraSite,
  fakeJiraToken,
} from '#src/connections/__tests__/support/jira-site-support.ts';

const running: ConnectionsHarness[] = [];
const sitesUrl = '/api/jira/sites';

class Sites {
  static async started() {
    const harness = new ConnectionsHarness();
    running.push(harness);
    return { harness, app: await harness.start() };
  }

  static add(props: {
    app: Awaited<ReturnType<ConnectionsHarness['start']>>;
    userId?: string;
    payload?: Record<string, string>;
  }) {
    return props.app.inject({
      method: 'POST',
      url: sitesUrl,
      headers: ConnectionsHarness.cookie(props.userId ?? adaId),
      payload: {
        site: fakeJiraSite,
        email: fakeJiraEmail,
        token: fakeJiraToken,
        ...props.payload,
      },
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

describe('jira site routes', () => {
  it('need a signed-in person', async () => {
    const { app } = await Sites.started();

    const responses = await Promise.all([
      app.inject({ url: sitesUrl }),
      app.inject({
        method: 'POST',
        url: sitesUrl,
        payload: {
          site: fakeJiraSite,
          email: fakeJiraEmail,
          token: fakeJiraToken,
        },
      }),
      app.inject({
        method: 'DELETE',
        url: `${sitesUrl}/${crypto.randomUUID()}`,
      }),
    ]);

    expect(responses.map(({ statusCode }) => statusCode)).toEqual([
      401, 401, 401,
    ]);
  });

  it('list no sites before one is added', async () => {
    const { app } = await Sites.started();

    const response = await app.inject({
      url: sitesUrl,
      headers: ConnectionsHarness.cookie(adaId),
    });

    expect(response.json()).toEqual({ sites: [] });
  });
});

describe('jira site routes adding', () => {
  it('add a checked site and show only its address, the account name, and the last four characters of the token', async () => {
    const { app, harness } = await Sites.started();

    const added = await Sites.add({ app });
    const listed = await app.inject({
      url: sitesUrl,
      headers: ConnectionsHarness.cookie(adaId),
    });

    const site = {
      id: expect.any(String),
      site: fakeJiraSite,
      accountName: 'Dev Example',
      token: { set: true, lastFour: 'abcd' },
      checkedAt: '2026-11-26T12:00:00.000Z',
      connectedAt: '2026-11-26T12:00:00.000Z',
    };
    expect(added.statusCode).toBe(201);
    expect(added.json()).toEqual(site);
    expect(listed.json()).toEqual({ sites: [site] });
    expect(added.body + listed.body).not.toContain(fakeJiraToken);
    expect(added.body + listed.body).not.toContain(fakeJiraEmail);
    expect(harness.siteCredentialInspector.inspected).toEqual([
      { site: fakeJiraSite, email: fakeJiraEmail, token: fakeJiraToken },
    ]);
  });

  it('add more than one site, each with its own credentials', async () => {
    const { app, harness } = await Sites.started();
    harness.siteCredentialInspector.accounts.set('second-synthetic-token', {
      site: 'second-synthetic.atlassian.net',
      accountId: 'synthetic-account-2',
      accountName: 'Dev Second',
    });

    await Sites.add({ app });
    await Sites.add({
      app,
      payload: {
        site: 'second-synthetic',
        token: 'second-synthetic-token',
      },
    });
    const listed = await app.inject({
      url: sitesUrl,
      headers: ConnectionsHarness.cookie(adaId),
    });

    expect(
      listed
        .json<{ sites: { site: string }[] }>()
        .sites.map(({ site }) => site),
    ).toEqual([fakeJiraSite, 'second-synthetic.atlassian.net']);
  });
});

describe('jira site routes between workspaces', () => {
  it('show each workspace only its own sites', async () => {
    const { app } = await Sites.started();
    await Sites.add({ app });

    const response = await app.inject({
      url: sitesUrl,
      headers: ConnectionsHarness.cookie(graceId),
    });

    expect(response.json()).toEqual({ sites: [] });
  });
});

describe('jira site routes removing', () => {
  it('remove a site and answer the sites left', async () => {
    const { app, harness } = await Sites.started();
    const { id } = (await Sites.add({ app })).json<{ id: string }>();

    const removed = await app.inject({
      method: 'DELETE',
      url: `${sitesUrl}/${id}`,
      headers: ConnectionsHarness.cookie(adaId),
    });

    expect(removed.statusCode).toBe(200);
    expect(removed.json()).toEqual({ sites: [] });
    expect(harness.jiraSiteRows.rows.size).toBe(0);
  });

  it('answer 404 to another workspace removing a site, and leave it in place', async () => {
    const { app, harness } = await Sites.started();
    const { id } = (await Sites.add({ app })).json<{ id: string }>();

    const refused = await app.inject({
      method: 'DELETE',
      url: `${sitesUrl}/${id}`,
      headers: ConnectionsHarness.cookie(graceId),
    });
    const missing = await app.inject({
      method: 'DELETE',
      url: `${sitesUrl}/${crypto.randomUUID()}`,
      headers: ConnectionsHarness.cookie(adaId),
    });

    expect(refused.statusCode).toBe(404);
    expect(refused.json()).toMatchObject({ code: 'JIRA_SITE_NOT_FOUND' });
    expect(missing.statusCode).toBe(404);
    expect(harness.jiraSiteRows.rows.size).toBe(1);
  });
});

describe('jira site routes refusals', () => {
  it('answer 422 with a message for credentials Atlassian rejects, without the token', async () => {
    const { app, harness } = await Sites.started();

    const refused = await Sites.add({
      app,
      payload: { token: 'revoked-synthetic-token' },
    });

    expect(refused.statusCode).toBe(422);
    expect(refused.json()).toMatchObject({
      code: 'JIRA_SITE_REFUSED',
      message: expect.stringMatching(
        /rejected that email and token.*classic API token.*scopes/u,
      ),
    });
    expect(refused.body).not.toContain('revoked-synthetic-token');
    expect(harness.jiraSiteRows.rows.size).toBe(0);
  });
});

describe('jira site routes refusals by Atlassian', () => {
  it('answer 422 with a message for a site that does not exist', async () => {
    const { app, harness } = await Sites.started();
    harness.siteCredentialInspector.failures.set(
      fakeJiraToken,
      new SiteNotFoundError({ provider: 'jira', site: fakeJiraSite }),
    );

    const refused = await Sites.add({ app });

    expect(refused.statusCode).toBe(422);
    expect(refused.json()).toMatchObject({
      code: 'JIRA_SITE_REFUSED',
      message: expect.stringContaining('couldn’t find an Atlassian site'),
    });
    expect(harness.jiraSiteRows.rows.size).toBe(0);
  });

  it('answer 422 with a message for an account with no Jira access', async () => {
    const { app, harness } = await Sites.started();
    harness.siteCredentialInspector.failures.set(
      fakeJiraToken,
      new SiteAccessDeniedError({ provider: 'jira', site: fakeJiraSite }),
    );

    const refused = await Sites.add({ app });

    expect(refused.statusCode).toBe(422);
    expect(refused.json()).toMatchObject({
      message: expect.stringContaining('no Jira access'),
    });
    expect(harness.jiraSiteRows.rows.size).toBe(0);
  });

  it('answer 502 when Atlassian gives no usable answer, and keep nothing', async () => {
    const { app, harness } = await Sites.started();
    harness.siteCredentialInspector.failures.set(
      fakeJiraToken,
      new SiteUnavailableError({ provider: 'jira', site: fakeJiraSite }),
    );

    const failed = await Sites.add({ app });

    expect(failed.statusCode).toBe(502);
    expect(failed.json()).toMatchObject({ code: 'JIRA_SITE_UNAVAILABLE' });
    expect(harness.jiraSiteRows.rows.size).toBe(0);
  });
});

describe('jira site routes refusals by Dash', () => {
  it('answer 422 for a site added again with the same email', async () => {
    const { app, harness } = await Sites.started();
    await Sites.add({ app });

    const again = await Sites.add({ app });

    expect(again.statusCode).toBe(422);
    expect(again.json()).toMatchObject({
      message: expect.stringContaining('already connected'),
    });
    expect(harness.jiraSiteRows.rows.size).toBe(1);
  });

  it('refuse a body that is not an email and a bare token', async () => {
    const { app, harness } = await Sites.started();

    const responses = await Promise.all([
      Sites.add({ app, payload: { email: 'not an email' } }),
      Sites.add({ app, payload: { token: 'has spaces in it' } }),
      Sites.add({ app, payload: { site: '' } }),
    ]);

    expect(responses.map(({ statusCode }) => statusCode)).toEqual([
      400, 400, 400,
    ]);
    expect(harness.siteCredentialInspector.inspected).toEqual([]);
  });
});

describe('jira site routes rate limit', () => {
  it('limit how often one person may add or remove sites, then let the next window through', async () => {
    const { app } = await Sites.started();
    const attempt = async () =>
      Sites.add({ app, payload: { token: 'unknown-synthetic-token' } });

    const statuses: number[] = [];
    for (let count = 0; count < 11; count += 1) {
      statuses.push((await attempt()).statusCode);
    }
    const removed = await app.inject({
      method: 'DELETE',
      url: `${sitesUrl}/${crypto.randomUUID()}`,
      headers: ConnectionsHarness.cookie(adaId),
    });
    vi.setSystemTime(Date.now() + 15 * 60 * 1000);

    expect(statuses).toEqual([...Array<number>(10).fill(422), 429]);
    expect(removed.statusCode).toBe(429);
    expect((await attempt()).statusCode).toBe(422);
  });
});
