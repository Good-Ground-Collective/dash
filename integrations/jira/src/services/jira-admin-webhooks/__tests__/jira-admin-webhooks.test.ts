import {
  JiraAdminRequiredError,
  SiteCredentialsRejectedError,
  SiteNotFoundError,
  SiteUnavailableError,
} from '@dash/integrations-core';
import { describe, expect, it, vi } from 'vitest';

import { JiraAdminWebhooks } from '#src/services/jira-admin-webhooks/jira-admin-webhooks.ts';

const credentials = {
  site: 'example-synthetic.atlassian.net',
  email: 'dev@example.com',
  token: 'synthetic-token-abcd',
};

const webhooksUrl =
  'https://example-synthetic.atlassian.net/rest/webhooks/1.0/webhook';

const webhook = {
  name: 'Dash',
  url: 'https://dash.example/mc/integrations/jira/webhooks/hook-1',
  secret: 'synthetic-secret',
};

const sent = {
  ...webhook,
  events: ['jira:issue_created', 'jira:issue_updated', 'jira:issue_deleted'],
  filters: { 'issue-related-events-section': '' },
  excludeBody: false,
};

const stored = {
  self: `${webhooksUrl}/72`,
  name: webhook.name,
  url: webhook.url,
  events: sent.events,
};

class Site {
  static answering(response: Response) {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(response);
    const admin = new JiraAdminWebhooks({ ...credentials, fetch: fetcher });
    return { fetcher, admin };
  }

  static status(status: number) {
    return Site.answering(Response.json({}, { status }));
  }

  /** The request the client made: its address, method, headers and parsed body. */
  static request(fetcher: ReturnType<typeof Site.answering>['fetcher']) {
    const [url, init] = fetcher.mock.calls[0] ?? [];
    return {
      url,
      method: init?.method,
      headers: init?.headers,
      redirect: init?.redirect,
      body: init?.body === undefined ? undefined : JSON.parse(`${init.body}`),
    };
  }
}

const basic = `Basic ${Buffer.from('dev@example.com:synthetic-token-abcd').toString('base64')}`;

describe('JiraAdminWebhooks requests', () => {
  it('registers the issue events with an empty filter and the secret, and reads the id from self', async () => {
    const { admin, fetcher } = Site.answering(
      Response.json({ self: `${webhooksUrl}/72` }, { status: 201 }),
    );

    const registered = await admin.register(webhook);

    expect(registered).toEqual({ webhookId: '72' });
    expect(Site.request(fetcher)).toEqual({
      url: webhooksUrl,
      method: 'POST',
      headers: {
        accept: 'application/json',
        authorization: basic,
        'content-type': 'application/json',
      },
      redirect: 'manual',
      body: sent,
    });
  });

  it('reads one webhook', async () => {
    const { admin, fetcher } = Site.answering(Response.json(stored));

    const read = await admin.get({ webhookId: '72' });

    expect(read).toEqual({
      webhookId: '72',
      name: webhook.name,
      url: webhook.url,
      events: sent.events,
    });
    expect(Site.request(fetcher)).toMatchObject({
      url: `${webhooksUrl}/72`,
      method: 'GET',
    });
  });

  it('rotates with a PUT of the whole webhook', async () => {
    const { admin, fetcher } = Site.answering(Response.json(stored));

    await admin.rotate({ ...webhook, webhookId: '72' });

    expect(Site.request(fetcher)).toMatchObject({
      url: `${webhooksUrl}/72`,
      method: 'PUT',
      body: sent,
    });
  });

  it('removes a webhook', async () => {
    const { admin, fetcher } = Site.answering(
      new Response(null, { status: 204 }),
    );

    await admin.remove({ webhookId: '72' });

    expect(Site.request(fetcher)).toMatchObject({
      url: `${webhooksUrl}/72`,
      method: 'DELETE',
    });
  });
});

describe('JiraAdminWebhooks refusals', () => {
  it.each([
    { status: 401, error: SiteCredentialsRejectedError },
    { status: 403, error: JiraAdminRequiredError },
    { status: 404, error: SiteNotFoundError },
    { status: 302, error: SiteNotFoundError },
    { status: 500, error: SiteUnavailableError },
  ])(
    'throws $error.name for a $status, without the token or secret',
    async ({ status, error }) => {
      const { admin } = Site.answering(
        status === 302
          ? new Response(null, { status })
          : Response.json({}, { status }),
      );

      const failure = await admin
        .register(webhook)
        .catch((caught: Error) => caught);

      expect(failure).toBeInstanceOf(error);
      expect(String(failure)).not.toContain(credentials.token);
      expect(String(failure)).not.toContain(webhook.secret);
    },
  );

  it('throws SiteUnavailableError for a created webhook with no usable self address', async () => {
    const { admin } = Site.answering(Response.json({}, { status: 201 }));

    await expect(admin.register(webhook)).rejects.toBeInstanceOf(
      SiteUnavailableError,
    );
  });

  it('throws SiteUnavailableError when the site does not answer in time', async () => {
    const hanging = vi.fn<typeof fetch>().mockImplementation(
      async (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('timed out', 'TimeoutError'));
          });
        }),
    );
    const admin = new JiraAdminWebhooks({
      ...credentials,
      fetch: hanging,
      timeoutMs: 5,
    });

    await expect(admin.register(webhook)).rejects.toBeInstanceOf(
      SiteUnavailableError,
    );
  });
});
