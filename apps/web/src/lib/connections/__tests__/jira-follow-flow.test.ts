import { describe, expect, it } from 'vitest';
import { HttpJiraFollows } from '#lib/api/jira-follows/jira-follows.ts';
import { JiraFollowFlow } from '#lib/connections/jira-follow-flow.ts';

const siteId = '0b7d6a1e-1111-4c1a-9a51-2f1f6a3c0004';
const idea = {
  key: 'NOVA-1',
  summary: 'Faster onboarding',
  kind: 'idea' as const,
};
const epic = {
  key: 'ACME-7',
  summary: 'Guided setup',
  kind: 'epic' as const,
};

interface Sent {
  url: string;
  method: string | undefined;
  body: string;
}

/** A flow over a Mission Control that answers each call with the next of `answers`. */
class Harness {
  readonly sent: Sent[] = [];
  readonly flow: JiraFollowFlow;
  private readonly answers: (() => Response)[];

  constructor(props: { answers: (() => Response)[] }) {
    this.answers = [...props.answers];
    this.flow = new JiraFollowFlow({
      follows: new HttpJiraFollows({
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

describe('JiraFollowFlow', () => {
  it('lists what is followed on a site', async () => {
    const harness = new Harness({
      answers: [() => Response.json({ follows: [idea] })],
    });

    expect(await harness.flow.load({ id: siteId })).toEqual({
      kind: 'follows',
      follows: [idea],
    });
    expect(harness.sent).toEqual([
      {
        url: `https://api.example.test/api/jira/sites/${siteId}/follows`,
        method: 'GET',
        body: '',
      },
    ]);
  });

  it('searches with the trimmed text, encoded', async () => {
    const harness = new Harness({
      answers: [() => Response.json({ matches: [idea, epic] })],
    });

    const outcome = await harness.flow.search({
      id: siteId,
      text: '  set up & go ',
    });

    expect(outcome).toEqual({ kind: 'matches', matches: [idea, epic] });
    expect(harness.sent[0]?.url).toBe(
      `https://api.example.test/api/jira/sites/${siteId}/follow-search?q=set+up+%26+go`,
    );
  });

  it('finds nothing for fewer than two characters without calling Mission Control', async () => {
    const harness = new Harness({ answers: [] });

    const outcome = await harness.flow.search({ id: siteId, text: ' n ' });

    expect(outcome).toEqual({ kind: 'matches', matches: [] });
    expect(harness.sent).toEqual([]);
  });
});

describe('JiraFollowFlow changing and refusals', () => {
  it('follows with a POST and unfollows with a DELETE, each answering what is followed', async () => {
    const harness = new Harness({
      answers: [
        () => Response.json({ follows: [idea] }, { status: 201 }),
        () => Response.json({ follows: [] }),
      ],
    });

    const followed = await harness.flow.follow({ id: siteId, work: idea });
    const unfollowed = await harness.flow.unfollow({
      id: siteId,
      key: 'NOVA-1',
    });

    expect(followed).toEqual({ kind: 'follows', follows: [idea] });
    expect(unfollowed).toEqual({ kind: 'follows', follows: [] });
    expect(harness.sent).toEqual([
      {
        url: `https://api.example.test/api/jira/sites/${siteId}/follows`,
        method: 'POST',
        body: JSON.stringify(idea),
      },
      {
        url: `https://api.example.test/api/jira/sites/${siteId}/follows/NOVA-1`,
        method: 'DELETE',
        body: '',
      },
    ]);
  });
});

describe('JiraFollowFlow refusals', () => {
  it('shows the message of a refused search and a generic one for any other failure', async () => {
    const harness = new Harness({
      answers: [
        Harness.refusal({
          status: 422,
          code: 'JIRA_SITE_REFUSED',
          message: 'Atlassian rejected the token for example.atlassian.net.',
        }),
        Harness.refusal({
          status: 500,
          code: 'INTERNAL',
          message: 'stack trace here',
        }),
      ],
    });

    const refused = await harness.flow.search({ id: siteId, text: 'nova' });
    const failed = await harness.flow.search({ id: siteId, text: 'nova' });

    expect(refused).toEqual({
      kind: 'problem',
      message: 'Atlassian rejected the token for example.atlassian.net.',
    });
    expect(failed).toEqual({
      kind: 'problem',
      message: 'Dash couldn’t search that site. Try again.',
    });
  });

  it('reports a lost session as signed out', async () => {
    const harness = new Harness({
      answers: [
        Harness.refusal({ status: 401, code: 'SIGN_IN_REQUIRED', message: '' }),
      ],
    });

    expect(await harness.flow.load({ id: siteId })).toEqual({
      kind: 'signed-out',
    });
  });
});
