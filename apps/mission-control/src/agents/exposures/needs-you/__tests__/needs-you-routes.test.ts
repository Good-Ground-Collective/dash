import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  agent,
  bench,
} from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import { AgentsHarness } from '#src/agents/__tests__/support/agents-harness.ts';

let served: AgentsHarness;

const question = {
  text: 'Which database?',
  options: [{ label: 'Postgres', description: 'The default' }],
};

beforeEach(async () => {
  served = await AgentsHarness.start();
  await served.useBenchKey(bench);
});

afterEach(async () => {
  vi.useRealTimers();
  await served.stop();
});

describe('GET /api/needs-you', () => {
  it.each([
    ['an API key', true],
    ['no session', false],
  ])('answers 401 to %s', async (_label, withKey) => {
    const headers = withKey
      ? { authorization: `Bearer ${(await served.keyFor(agent)).secret}` }
      : {};

    const response = await served.needsYou({ headers });

    expect(response).toMatchObject({
      statusCode: 401,
      body: { code: 'SIGN_IN_REQUIRED' },
    });
  });

  it('lists the open items newest first', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() });
    await served.heartbeat({
      sessionId: 'older',
      seq: 1,
      status: 'question',
      question,
    });
    vi.setSystemTime(Date.now() + 1000);
    await served.heartbeat({
      sessionId: 'newer',
      seq: 1,
      status: 'question',
      question,
    });

    const items = await served.openNeedsYou();

    expect(
      items.map((item) =>
        item.kind === 'needs_input' || item.kind === 'stopped_responding'
          ? item.sessionId
          : '',
      ),
    ).toEqual(['newer', 'older']);
  });
});

describe('GET /api/needs-you objectives', () => {
  it("lists only the viewer's own orphaned objective items beside every agent item", async () => {
    const owner = served.accounts.personIdOf({ email: 'ada@example.com' });
    const grace = await served.accounts.signIn({ email: 'grace@example.com' });
    const graceId = served.accounts.personIdOf({ email: 'grace@example.com' });
    await served.heartbeat({
      sessionId: 'asked',
      seq: 1,
      status: 'question',
      question,
    });
    await served.needsYouItems.openForObjective({
      userId: owner,
      nodeId: 'initiative-mine',
      title: 'Mine',
    });
    await served.needsYouItems.openForObjective({
      userId: graceId,
      nodeId: 'initiative-hers',
      title: 'Hers',
    });

    const mine = await served.openNeedsYou();
    const hers = await served.openNeedsYou({ cookie: grace });

    expect(mine.map((item) => item.kind).toSorted()).toEqual([
      'needs_input',
      'orphaned_objective',
    ]);
    expect(
      mine.filter((item) => item.kind === 'orphaned_objective'),
    ).toMatchObject([
      { objective: { nodeId: 'initiative-mine', title: 'Mine' } },
    ]);
    expect(hers.map((item) => item.kind).toSorted()).toEqual([
      'needs_input',
      'orphaned_objective',
    ]);
    expect(
      hers.filter((item) => item.kind === 'orphaned_objective'),
    ).toMatchObject([{ objective: { nodeId: 'initiative-hers' } }]);
  });
});

describe('GET /api/needs-you Jira issues', () => {
  it("lists only the viewer's own due Jira issues", async () => {
    const owner = served.accounts.personIdOf({ email: 'ada@example.com' });
    const grace = await served.accounts.signIn({ email: 'grace@example.com' });
    const graceId = served.accounts.personIdOf({ email: 'grace@example.com' });
    const issue = {
      key: 'DL-10',
      summary: 'Draft the synthetic report',
      url: 'https://example.atlassian.net/browse/DL-10',
      dueDate: '2026-11-30',
    };
    await served.needsYouItems.replaceJiraDue({
      userId: owner,
      connectionId: crypto.randomUUID(),
      issues: [issue],
      resolveDueBefore: null,
    });
    await served.needsYouItems.replaceJiraDue({
      userId: graceId,
      connectionId: crypto.randomUUID(),
      issues: [{ ...issue, key: 'DL-20' }],
      resolveDueBefore: null,
    });

    const mine = await served.openNeedsYou();
    const hers = await served.openNeedsYou({ cookie: grace });

    expect(mine).toMatchObject([{ kind: 'jira_due_issue', issue }]);
    expect(hers).toMatchObject([
      { kind: 'jira_due_issue', issue: { key: 'DL-20' } },
    ]);
  });
});

describe('Needs you where', () => {
  it('carries where the agent runs on the listed item and on needs-you.opened', async () => {
    await served.heartbeat({
      seq: 1,
      status: 'question',
      question,
      machine: 'studio-mini',
    });
    const where = {
      harness: 'claude-code',
      machine: 'studio-mini',
      benchId: 'studio-mac',
      reporterName: 'seth-laptop',
    };

    expect(await served.openNeedsYou()).toMatchObject([{ where }]);
    const opened = served.published.filter(
      (event) => event.type === 'needs-you.opened',
    );
    expect(opened).toMatchObject([{ data: { where } }]);
  });

  it('says where a session that has not reported a machine runs without one', async () => {
    await served.heartbeat({ seq: 1, status: 'question', question });

    expect(await served.openNeedsYou()).toMatchObject([
      { where: { harness: 'claude-code', machine: null } },
    ]);
  });
});

describe('Needs you where from subagents', () => {
  it('takes where from a subagent’s row while only a subagent has reported, without a machine', async () => {
    await served.heartbeat({
      seq: 1,
      agentId: 'plan-1',
      status: 'question',
      question,
      machine: 'studio-mini',
    });
    const where = {
      harness: 'claude-code',
      machine: null,
      benchId: 'studio-mac',
      reporterName: 'seth-laptop',
    };

    expect(await served.openNeedsYou()).toMatchObject([{ where }]);
    const opened = served.published.filter(
      (event) => event.type === 'needs-you.opened',
    );
    expect(opened).toMatchObject([{ data: { where } }]);
  });

  it('reads where when listing and resolving, so a machine the session reports later shows', async () => {
    await served.heartbeat({
      seq: 1,
      agentId: 'plan-1',
      status: 'question',
      question,
    });
    await served.heartbeat({
      seq: 2,
      status: 'working',
      machine: 'studio-mini',
    });

    expect(await served.openNeedsYou()).toMatchObject([
      { where: { machine: 'studio-mini' } },
    ]);
    await served.heartbeat({ seq: 3, agentId: 'plan-1', status: 'working' });
    const resolved = served.published.filter(
      (event) => event.type === 'needs-you.resolved',
    );
    expect(resolved).toMatchObject([
      { data: { where: { machine: 'studio-mini' } } },
    ]);
  });

  it('says where the session’s own row runs ahead of a subagent’s', async () => {
    await served.heartbeat({
      seq: 1,
      agentId: 'plan-1',
      status: 'question',
      question,
    });
    await served.heartbeat({ seq: 2, status: 'working', machine: 'own-box' });

    expect(await served.openNeedsYou()).toMatchObject([
      { where: { machine: 'own-box', benchId: 'studio-mac' } },
    ]);
  });
});

describe('Needs you triage opening', () => {
  it('opens one item carrying the question verbatim for a needs-input heartbeat', async () => {
    await served.heartbeat({ seq: 1, status: 'question', question });

    expect(await served.openNeedsYou()).toMatchObject([
      { agentId: null, question, resolvedAt: null },
    ]);
    expect(served.publishedNeedsYouTypes()).toEqual(['needs-you.opened']);
  });

  it('does not open a second item when the session reports needing input again', async () => {
    await served.heartbeat({ seq: 1, status: 'question', question });
    await served.heartbeat({ seq: 2, status: 'question', question });

    expect(await served.openNeedsYou()).toHaveLength(1);
    expect(served.publishedNeedsYouTypes()).toEqual(['needs-you.opened']);
  });
});

describe('Needs you triage resolving', () => {
  it('resolves the item when the session works again', async () => {
    await served.heartbeat({ seq: 1, status: 'question', question });
    await served.heartbeat({ seq: 2, status: 'working' });

    expect(await served.openNeedsYou()).toEqual([]);
    expect(served.needsYouItems.items).toMatchObject([
      { resolvedAt: expect.any(String) },
    ]);
    expect(served.publishedNeedsYouTypes()).toEqual([
      'needs-you.opened',
      'needs-you.resolved',
    ]);
  });

  it('opens a subagent’s question as its own item and resolves it on its own', async () => {
    await served.heartbeat({ seq: 1, status: 'question', question });
    await served.heartbeat({
      seq: 2,
      agentId: 'plan-1',
      status: 'question',
      question: { text: 'Which branch?' },
    });

    expect(await served.openNeedsYou()).toHaveLength(2);

    await served.heartbeat({ seq: 3, agentId: 'plan-1', status: 'working' });

    expect(await served.openNeedsYou()).toMatchObject([
      { agentId: null, question },
    ]);
  });

  it.each(['complete', 'failed'] as const)(
    'resolves the session’s own and its subagents’ items when the session ends as %s',
    async (status) => {
      await served.heartbeat({ seq: 1, status: 'question', question });
      await served.heartbeat({
        seq: 2,
        agentId: 'plan-1',
        status: 'question',
        question: { text: 'Which branch?' },
      });

      await served.heartbeat({ seq: 3, status });

      expect(await served.openNeedsYou()).toEqual([]);
      expect(served.publishedNeedsYouTypes()).toEqual([
        'needs-you.opened',
        'needs-you.opened',
        'needs-you.resolved',
        'needs-you.resolved',
      ]);
    },
  );

  it('opens a new item when the session asks again after being answered', async () => {
    await served.heartbeat({ seq: 1, status: 'question', question });
    await served.heartbeat({ seq: 2, status: 'working' });
    await served.heartbeat({ seq: 3, status: 'question', question });

    expect(await served.openNeedsYou()).toHaveLength(1);
    expect(served.needsYouItems.items).toHaveLength(2);
  });

  it('ignores a heartbeat older than the state it would replace', async () => {
    await served.heartbeat({ seq: 5, status: 'question', question });
    await served.heartbeat({ seq: 2, status: 'working' });

    expect(await served.openNeedsYou()).toHaveLength(1);
  });
});
