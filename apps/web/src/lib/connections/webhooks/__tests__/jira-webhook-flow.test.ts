import { describe, expect, it } from 'vitest';
import { HttpJiraSites } from '#lib/api/jira-sites/jira-sites.ts';
import { JiraWebhookFlow } from '#lib/connections/webhooks/jira-webhook-flow.ts';

const siteId = '0b7d6a1e-1111-4c1a-9a51-2f1f6a3c0004';
const registered = {
  registered: true,
  lastDeliveryAt: null,
  lastDeliveryEvent: null,
} as const;

/** A flow over a Mission Control that answers every call the same way, noting what was asked. */
class Harness {
  readonly asked: string[] = [];
  readonly flow: JiraWebhookFlow;

  constructor(answer: { status: number; body: object }) {
    this.flow = new JiraWebhookFlow({
      webhooks: new HttpJiraSites({
        baseUrl: 'https://api.example.test',
        fetch: async (input, init) => {
          this.asked.push(`${init?.method} ${new URL(String(input)).pathname}`);
          return Response.json(answer.body, { status: answer.status });
        },
      }),
    });
  }
}

describe('JiraWebhookFlow', () => {
  it.each([
    { webhook: { registered: false } as const, path: 'webhook' },
    { webhook: registered, path: 'webhook/rotate' },
  ])('posts to $path for that state', async ({ webhook, path }) => {
    const harness = new Harness({ status: 200, body: registered });

    const row = await harness.flow.change({ siteId, webhook });

    expect(harness.asked).toEqual([`POST /api/jira/sites/${siteId}/${path}`]);
    expect(row).toEqual({
      kind: 'shown',
      webhook: registered,
      refusal: null,
    });
  });

  it('gives a site another person added no row', async () => {
    const harness = new Harness({
      status: 404,
      body: { code: 'JIRA_SITE_NOT_FOUND' },
    });

    expect(await harness.flow.read({ siteId })).toEqual({ kind: 'not-yours' });
  });

  it.each([
    { status: 403, code: 'JIRA_ADMIN_REQUIRED', label: 'Needs Jira admin' },
    {
      status: 422,
      code: 'JIRA_CREDENTIALS_REJECTED',
      label: 'Credentials rejected',
    },
    { status: 409, code: 'JIRA_WEBHOOK_BUSY', label: 'Failed' },
  ])('says $label for $code', async ({ status, code, label }) => {
    const harness = new Harness({ status, body: { code } });

    const row = await harness.flow.change({ siteId, webhook: registered });

    expect(row).toEqual({
      kind: 'shown',
      webhook: registered,
      refusal: { label, tone: 'warn' },
    });
  });

  it.each(['JIRA_SITE_REFUSED', 'JIRA_WEBHOOK_NOT_REGISTERED'])(
    'offers to register again when a rotation answers %s',
    async (code) => {
      const harness = new Harness({ status: 422, body: { code } });

      const row = await harness.flow.change({ siteId, webhook: registered });

      expect(row).toEqual({
        kind: 'shown',
        webhook: { registered: false },
        refusal: null,
      });
    },
  );
});
