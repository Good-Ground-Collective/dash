import { describe, expect, it } from 'vitest';
import { HttpJiraSites } from '#lib/api/jira-sites/jira-sites.ts';
import { JiraSiteFlow } from '#lib/connections/jira-site-flow.ts';

const siteId = '0b7d6a1e-1111-4c1a-9a51-2f1f6a3c0004';
const site = {
  id: siteId,
  site: 'example-synthetic.atlassian.net',
  accountName: 'Dev Example',
  token: { set: true, lastFour: 'abcd' },
  checkedAt: '2026-11-30T12:00:00.000Z',
  connectedAt: '2026-11-30T12:00:00.000Z',
};
const credentials = {
  site: ' example-synthetic ',
  email: ' dev@example.com ',
  token: ' synthetic-token-abcd ',
};

interface Sent {
  url: string;
  method: string | undefined;
  body: string;
}

/** A flow over a Mission Control that answers each call with the next of `answers`. */
class Harness {
  readonly sent: Sent[] = [];
  readonly flow: JiraSiteFlow;
  private readonly answers: (() => Response)[];

  constructor(props: { answers: (() => Response)[] }) {
    this.answers = [...props.answers];
    this.flow = new JiraSiteFlow({
      sites: new HttpJiraSites({
        baseUrl: 'https://api.example.test',
        fetch: async (input, init) => {
          this.sent.push({
            url: String(input),
            method: init?.method,
            body: String(init?.body ?? ''),
          });
          const answer = this.answers.shift();
          return answer === undefined
            ? new Response(null, { status: 500 })
            : answer();
        },
      }),
    });
  }

  static refusal(props: { status: number; code: string; message: string }) {
    return () =>
      Response.json(
        { code: props.code, message: props.message },
        { status: props.status },
      );
  }
}

describe('JiraSiteFlow loading and adding', () => {
  it('lists the sites Mission Control has', async () => {
    const harness = new Harness({
      answers: [() => Response.json({ sites: [site] })],
    });

    expect(await harness.flow.load()).toEqual({
      kind: 'sites',
      sites: [site],
      added: null,
    });
    expect(harness.sent).toEqual([
      {
        url: 'https://api.example.test/api/jira/sites',
        method: 'GET',
        body: '',
      },
    ]);
  });

  it('adds the trimmed credentials with a POST, then lists the sites', async () => {
    const harness = new Harness({
      answers: [
        () => Response.json(site, { status: 201 }),
        () => Response.json({ sites: [site] }),
      ],
    });

    const outcome = await harness.flow.add(credentials);

    expect(outcome).toEqual({
      kind: 'sites',
      sites: [site],
      added: 'example-synthetic.atlassian.net',
    });
    expect(harness.sent[0]).toEqual({
      url: 'https://api.example.test/api/jira/sites',
      method: 'POST',
      body: JSON.stringify({
        site: 'example-synthetic',
        email: 'dev@example.com',
        token: 'synthetic-token-abcd',
      }),
    });
  });

  it('asks for what is missing without calling Mission Control', async () => {
    const harness = new Harness({ answers: [] });

    const outcome = await harness.flow.add({ ...credentials, token: '  ' });

    expect(outcome.kind).toBe('problem');
    expect(harness.sent).toEqual([]);
  });
});

describe('JiraSiteFlow refusals', () => {
  it('shows the message of a refused site, without the token', async () => {
    const harness = new Harness({
      answers: [
        Harness.refusal({
          status: 422,
          code: 'JIRA_SITE_REFUSED',
          message: 'Atlassian rejected that email and token.',
        }),
      ],
    });

    const outcome = await harness.flow.add(credentials);

    expect(outcome).toEqual({
      kind: 'problem',
      message: 'Atlassian rejected that email and token.',
      aboutInput: true,
    });
    expect(JSON.stringify(outcome)).not.toContain('synthetic-token-abcd');
  });

  it('says a generic thing when Mission Control fails without a message to show', async () => {
    const harness = new Harness({
      answers: [
        () => new Response('<html>bad gateway</html>', { status: 502 }),
      ],
    });

    expect(await harness.flow.add(credentials)).toEqual({
      kind: 'problem',
      message: 'Dash couldn’t add that site. Try again.',
      aboutInput: false,
    });
  });
});

describe('JiraSiteFlow marking the entered values', () => {
  it('faults the entered values only for a refusal, not for an outage or a rate limit', async () => {
    const harness = new Harness({
      answers: [
        Harness.refusal({
          status: 502,
          code: 'JIRA_SITE_UNAVAILABLE',
          message: 'Atlassian didn’t answer.',
        }),
        Harness.refusal({
          status: 429,
          code: 'JIRA_SITE_RATE_LIMITED',
          message: 'Too many site changes.',
        }),
      ],
    });

    expect(await harness.flow.add(credentials)).toMatchObject({
      message: 'Atlassian didn’t answer.',
      aboutInput: false,
    });
    expect(await harness.flow.add(credentials)).toMatchObject({
      message: 'Too many site changes.',
      aboutInput: false,
    });
  });

  it('faults the entered values when a field is missing', async () => {
    const harness = new Harness({ answers: [] });

    expect(await harness.flow.add({ ...credentials, site: ' ' })).toMatchObject(
      { aboutInput: true },
    );
  });

  it('reports a signed-out session', async () => {
    const harness = new Harness({
      answers: [
        Harness.refusal({
          status: 401,
          code: 'SIGN_IN_REQUIRED',
          message: 'Sign in',
        }),
      ],
    });

    expect(await harness.flow.load()).toEqual({ kind: 'signed-out' });
  });
});

describe('JiraSiteFlow removing', () => {
  it('removes a site with a DELETE and shows the sites left', async () => {
    const harness = new Harness({
      answers: [() => Response.json({ sites: [] })],
    });

    const outcome = await harness.flow.remove({ id: siteId });

    expect(outcome).toEqual({ kind: 'sites', sites: [], added: null });
    expect(harness.sent).toEqual([
      {
        url: `https://api.example.test/api/jira/sites/${siteId}`,
        method: 'DELETE',
        body: '',
      },
    ]);
  });
});
