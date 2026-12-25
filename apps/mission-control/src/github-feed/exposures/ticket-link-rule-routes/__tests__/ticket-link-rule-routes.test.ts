import type { InjectOptions } from 'fastify';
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

const jira = {
  prefix: 'ABC-',
  urlTemplate: 'https://example.atlassian.net/browse/ABC-<num>',
};

class TicketLinks {
  static async call(props: {
    harness: GithubFeedHarness;
    method: 'GET' | 'POST' | 'DELETE';
    connectionId: string;
    userId?: string;
    ruleId?: string | undefined;
    payload?: object | undefined;
  }) {
    const app = await props.harness.start();
    const base = `/integrations/github/connections/${props.connectionId}/ticket-links`;
    const options: InjectOptions = {
      method: props.method,
      url: props.ruleId === undefined ? base : `${base}/${props.ruleId}`,
      headers:
        props.userId === undefined
          ? {}
          : GithubFeedHarness.cookie(props.userId),
    };
    if (props.payload !== undefined) {
      options.payload = props.payload;
    }
    return app.inject(options);
  }

  static async add(props: {
    harness: GithubFeedHarness;
    connectionId?: string;
    payload: object;
  }) {
    return TicketLinks.call({
      harness: props.harness,
      method: 'POST',
      connectionId: props.connectionId ?? ownedId,
      userId: adaId,
      payload: props.payload,
    });
  }

  /** Ada with an owned connection and a guest connection, and Grace with one of her own. */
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
}

afterEach(async () => {
  await ServedGithubFeed.stopAll();
});

describe('ticket link routes need a signed-in person', () => {
  it.each(['GET', 'POST', 'DELETE'] as const)('%s', async (method) => {
    const harness = await TicketLinks.harness();

    const response = await TicketLinks.call({
      harness,
      method,
      connectionId: ownedId,
      ruleId: method === 'DELETE' ? unknownId : undefined,
      payload: method === 'POST' ? jira : undefined,
    });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({ code: 'SIGN_IN_REQUIRED' });
  });
});

describe('ticket link rules of a connection', () => {
  it('adds, lists and removes rules on an owned and a guest connection', async () => {
    const harness = await TicketLinks.harness();

    const added = await TicketLinks.add({ harness, payload: jira });
    const onGuest = await TicketLinks.add({
      harness,
      connectionId: guestId,
      payload: jira,
    });
    const ruleId = added.json().rules[0].id;
    const removed = await TicketLinks.call({
      harness,
      method: 'DELETE',
      connectionId: ownedId,
      userId: adaId,
      ruleId,
    });
    const listed = await TicketLinks.call({
      harness,
      method: 'GET',
      connectionId: guestId,
      userId: adaId,
    });

    expect(added.statusCode).toBe(201);
    expect(added.json()).toEqual({ rules: [{ id: ruleId, ...jira }] });
    expect(onGuest.statusCode).toBe(201);
    expect(removed.statusCode).toBe(200);
    expect(removed.json()).toEqual({ rules: [] });
    expect(listed.json().rules).toHaveLength(1);
  });

  it('trims what it saves', async () => {
    const harness = await TicketLinks.harness();

    const response = await TicketLinks.add({
      harness,
      payload: { prefix: ' ABC- ', urlTemplate: ` ${jira.urlTemplate} ` },
    });

    expect(response.json().rules[0]).toMatchObject(jira);
  });
});

describe('ticket link rules saved under earlier rules', () => {
  it('still lists and removes a stored rule that today’s draft rules would refuse', async () => {
    const harness = await TicketLinks.harness();
    const stored = await harness.ticketLinkRules.add({
      connectionId: ownedId,
      prefix: 'OLD',
      urlTemplate: 'http://example.com/<num>',
    });
    const ruleId = stored?.id ?? '';

    const listed = await TicketLinks.call({
      harness,
      method: 'GET',
      connectionId: ownedId,
      userId: adaId,
    });
    const removed = await TicketLinks.call({
      harness,
      method: 'DELETE',
      connectionId: ownedId,
      userId: adaId,
      ruleId,
    });

    expect(listed.statusCode).toBe(200);
    expect(listed.json().rules).toEqual([
      { id: ruleId, prefix: 'OLD', urlTemplate: 'http://example.com/<num>' },
    ]);
    expect(removed.statusCode).toBe(200);
    expect(removed.json()).toEqual({ rules: [] });
  });
});

describe('removing a ticket link', () => {
  it('answers 404 when removing a rule the connection does not have', async () => {
    const harness = await TicketLinks.harness();
    const added = await TicketLinks.add({
      harness,
      connectionId: guestId,
      payload: jira,
    });

    const response = await TicketLinks.call({
      harness,
      method: 'DELETE',
      connectionId: ownedId,
      userId: adaId,
      ruleId: added.json().rules[0].id,
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({
      code: 'TICKET_LINK_RULE_NOT_FOUND',
    });
  });
});

describe('POST ticket link refusals', () => {
  it.each([
    [
      'a template without <num>',
      { ...jira, urlTemplate: 'https://example.com/ABC-1' },
      'must contain <num> exactly once',
    ],
    [
      'a template with <num> twice',
      { ...jira, urlTemplate: 'https://example.com/<num>/<num>' },
      'must contain <num> exactly once',
    ],
    [
      'a template that is not https',
      { ...jira, urlTemplate: 'http://example.com/ABC-<num>' },
      'must start with https://',
    ],
    [
      'a prefix with a space',
      { ...jira, prefix: 'AB C-' },
      'may only contain letters, digits, hyphens and underscores',
    ],
    [
      'an empty prefix',
      { ...jira, prefix: '' },
      'Enter the prefix tickets start with',
    ],
  ])('refuses %s with a message', async (_name, payload, fragment) => {
    const harness = await TicketLinks.harness();

    const response = await TicketLinks.add({ harness, payload });

    expect(response.statusCode).toBe(400);
    expect(response.json().message).toContain(fragment);
    expect(
      await harness.ticketLinkRules.listFor({ connectionId: ownedId }),
    ).toEqual([]);
  });
});

describe('POST ticket link prefix conflicts', () => {
  it('refuses a prefix the connection already has, naming it', async () => {
    const harness = await TicketLinks.harness();
    await TicketLinks.add({ harness, payload: jira });

    const response = await TicketLinks.add({
      harness,
      payload: { ...jira, urlTemplate: 'https://other.example.com/<num>' },
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({
      code: 'TICKET_LINK_PREFIX_TAKEN',
      message: expect.stringContaining('ABC-'),
    });
  });

  it('refuses a prefix that differs from one the connection has only in letter case', async () => {
    const harness = await TicketLinks.harness();
    await TicketLinks.add({ harness, payload: jira });

    const response = await TicketLinks.add({
      harness,
      payload: { ...jira, prefix: 'abc-' },
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({
      code: 'TICKET_LINK_PREFIX_TAKEN',
    });
  });

  it('allows the same prefix on another connection', async () => {
    const harness = await TicketLinks.harness();
    await TicketLinks.add({ harness, payload: jira });

    const response = await TicketLinks.add({
      harness,
      connectionId: guestId,
      payload: jira,
    });

    expect(response.statusCode).toBe(201);
  });
});

describe('ticket link routes refuse connections the person did not make', () => {
  it.each([
    ['one another person made', otherId],
    ['that does not exist', unknownId],
  ])('with the same 404 for a connection %s', async (_name, connectionId) => {
    const harness = await TicketLinks.harness();
    const ruleId = unknownId;

    const responses = await Promise.all([
      TicketLinks.call({ harness, method: 'GET', connectionId, userId: adaId }),
      TicketLinks.add({ harness, connectionId, payload: jira }),
      TicketLinks.call({
        harness,
        method: 'DELETE',
        connectionId,
        userId: adaId,
        ruleId,
      }),
    ]);

    for (const response of responses) {
      expect(response.statusCode).toBe(404);
      expect(response.json()).toMatchObject({ code: 'CONNECTION_NOT_FOUND' });
    }
    expect(await harness.ticketLinkRules.listFor({ connectionId })).toEqual([]);
  });
});
