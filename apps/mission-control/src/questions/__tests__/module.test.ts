import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { bench } from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import { AskedQuestions } from '#src/questions/__tests__/support/needs-you-asks/asked-questions.ts';
import { AgentQuestionFixtures } from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import { DismissedRequests } from '#src/questions/__tests__/support/needs-you-asks/dismissed-requests.ts';
import { QuestionsHarness } from '#src/questions/__tests__/support/questions-harness.ts';

let served: QuestionsHarness;
let asked: AskedQuestions;
let dismissed: DismissedRequests;

beforeEach(async () => {
  served = await QuestionsHarness.start();
  await served.useBenchKey(bench);
  asked = new AskedQuestions({ served });
  dismissed = new DismissedRequests({ served });
});

afterEach(async () => {
  await served.stop();
});

const question = AgentQuestionFixtures.message;
const session = AgentQuestionFixtures.SESSION;

describe('POST /api/agents/:reporterName/mailbox Needs you', () => {
  it('opens a needs_input item for a session without one and announces it once to the owner', async () => {
    const message = question();
    const ownerId = served.accounts.personIdOf({ email: 'ada@example.com' });

    await served.deliverAsBench([message]);

    const items = await served.openNeedsYou();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      kind: 'needs_input',
      sessionId: session,
      agentId: null,
      question: {
        text: 'Which approach should the widget cache use?',
        options: [
          { label: 'In memory', description: 'Fast, lost on restart' },
          { label: 'On disk' },
        ],
      },
    });
    expect(served.openedEvents()).toMatchObject([
      {
        audience: { kind: 'person', userId: ownerId },
        data: { id: items[0]?.id, asks: [{ questionId: message.id }] },
      },
    ]);
  });
});

describe('POST /api/agents/:reporterName/mailbox linking', () => {
  it('links the question to the open item a question heartbeat opened, and announces that item again with its asks', async () => {
    await asked.heartbeatQuestion({ text: 'Which approach?' });
    const [opened] = await served.openNeedsYou();
    const message = question();

    await served.deliverAsBench([message]);

    const items = await served.openNeedsYou();
    expect(items).toHaveLength(1);
    expect(items[0]?.id).toBe(opened?.id);
    expect(served.openedEvents()).toMatchObject([
      { data: { id: opened?.id } },
      { data: { id: opened?.id, asks: [{ questionId: message.id }] } },
    ]);
    expect(await served.questions.find(message.id)).toMatchObject({
      needsYouItemId: opened?.id,
    });
  });

  it.each(['complete', 'failed', 'error'] as const)(
    'stores a session-level question without an item once its session has ended %s',
    async (status) => {
      await served.heartbeatAsBench({ sessionId: session, status });
      const message = question();

      await served.deliverAsBench([message]);

      expect(await served.openNeedsYou()).toEqual([]);
      expect(served.openedEvents()).toEqual([]);
      expect(await served.questions.find(message.id)).toMatchObject({
        needsYouItemId: null,
      });
    },
  );
});

describe('POST /api/agents/:reporterName/mailbox subagent linking', () => {
  it.each(['complete', 'failed', 'error'] as const)(
    'stores a subagent question without an item once the subagent reported %s under an active session',
    async (status) => {
      await served.heartbeatAsBench({ sessionId: session, status: 'working' });
      await served.heartbeatAsBench({
        sessionId: session,
        agentId: 'explore-1',
        status,
      });
      const message = AgentQuestionFixtures.subagentMessage('explore-1');

      await served.deliverAsBench([message]);

      expect(await served.openNeedsYou()).toEqual([]);
      expect(served.openedEvents()).toEqual([]);
      expect(await served.questions.find(message.id)).toMatchObject({
        needsYouItemId: null,
      });
    },
  );

  it('opens a separate item for a subagent’s question', async () => {
    const message = AgentQuestionFixtures.subagentMessage('explore-1');

    await served.deliverAsBench([message]);

    expect(await served.openNeedsYou()).toMatchObject([
      { agentId: 'explore-1', asks: [{ questionId: message.id }] },
    ]);
  });
});

describe('GET /api/needs-you asks', () => {
  it('lists the full question in asks on GET /api/needs-you', async () => {
    const message = AgentQuestionFixtures.fullyAskedMessage();

    await served.deliverAsBench([message]);

    const [item] = await served.openNeedsYou();
    expect(item?.asks).toEqual([
      {
        questionId: message.id,
        context: 'I am adding a cache to the widgets.',
        links: { repository: 'acme/widgets', branch: 'cache' },
        questions: [
          {
            question: 'Which approach should the widget cache use?',
            header: 'Cache',
            multiSelect: false,
            options: [
              { label: 'In memory', description: 'Fast, lost on restart' },
              { label: 'On disk', preview: 'const cache = disk();' },
            ],
            recommended: 'In memory',
          },
        ],
        blocking: true,
        openedAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT/u),
      },
    ]);
  });
});

describe('GET /api/needs-you asks of one session', () => {
  it('lists every open question of the session newest first, and announces them all', async () => {
    const older = question();
    const newer = question();

    await served.deliverAsBench([older]);
    await served.deliverAsBench([newer]);

    const [item] = await served.openNeedsYou();
    expect(item).toMatchObject({
      asks: [
        {
          questionId: newer.id,
          openedAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT/u),
        },
        {
          questionId: older.id,
          openedAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT/u),
        },
      ],
    });
    expect(served.openedEvents().at(-1)).toMatchObject({
      data: { asks: [{ questionId: newer.id }, { questionId: older.id }] },
    });
  });

  it('leaves asks off an item no question is linked to', async () => {
    await asked.heartbeatQuestion({ text: 'Which approach?' });

    const [item] = await served.openNeedsYou();

    expect(item).not.toHaveProperty('asks');
  });
});

describe('POST /api/needs-you/:id/answer deciding a permission ask', () => {
  it('allows once and fills answers for older readers', async () => {
    const ask = await asked.permission();
    const response = await asked.decide({
      ask,
      decision: {
        behavior: 'allow',
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.body).toMatchObject({
      payload: {
        outcome: 'answered',
        answeredIn: 'dash',
        decision: { behavior: 'allow' },
        answers: [
          {
            question: 'Allow Bash to run this command?',
            selected: ['Allow once'],
          },
        ],
      },
    });
    expect((await served.questions.find(ask.questionId))?.status).toBe(
      'answered',
    );
  });

  it('denies with a note, which travels as the decision note and as other', async () => {
    const ask = await asked.permission();
    const response = await asked.decide({
      ask,
      decision: {
        behavior: 'deny',
        note: 'Use the dev database instead.',
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.body).toMatchObject({
      payload: {
        decision: { behavior: 'deny', note: 'Use the dev database instead.' },
        answers: [
          { selected: ['Deny'], other: 'Use the dev database instead.' },
        ],
      },
    });
  });
});

describe('POST /api/needs-you/:id/answer refusing a permission answer', () => {
  it('answers 400 without a decision and leaves the ask open', async () => {
    const ask = await asked.permission();
    const response = await served.answer({
      itemId: ask.itemId,
      payload: AgentQuestionFixtures.decisionlessBody(ask.questionId),
    });

    expect(response).toMatchObject({
      statusCode: 400,
      body: { code: 'ANSWER_DECISION_REQUIRED' },
    });
    expect((await served.questions.find(ask.questionId))?.status).toBe('open');
  });

  it('answers 400 to a note on allow and leaves the ask open', async () => {
    const ask = await asked.permission();
    const response = await asked.decide({
      ask,
      decision: {
        behavior: 'allow',
        note: 'Go ahead.',
      },
    });

    expect(response.statusCode).toBe(400);
    expect((await served.questions.find(ask.questionId))?.status).toBe('open');
  });

  it('answers 400 to a decision on a question that is not a permission ask', async () => {
    const ask = await asked.plain();
    const response = await asked.decide({
      ask,
      decision: { behavior: 'allow' },
    });

    expect(response).toMatchObject({
      statusCode: 400,
      body: { code: 'ANSWER_DECISION_NOT_ASKED' },
    });
    expect((await served.questions.find(ask.questionId))?.status).toBe('open');
  });
});

describe('POST /api/needs-you/:id/answer an expired permission ask', () => {
  it('answers 409 in the closed shape and leaves the ask for the hook to withdraw', async () => {
    const expired = await asked.permission({
      emittedMinutesAgo: 30,
      lifetimeMinutes: 15,
    });

    const response = await asked.decide({
      ask: expired,
      decision: { behavior: 'allow' },
    });

    expect(response).toMatchObject({
      statusCode: 409,
      body: {
        code: 'QUESTION_CLOSED',
        closed: { outcome: 'withdrawn', answeredIn: null },
      },
    });
    expect((await served.questions.find(expired.questionId))?.status).toBe(
      'open',
    );
  });
});

describe('POST /api/agents/:reporterName/mailbox after a request was dismissed', () => {
  it('lists the dismissed item again with a question the same session then asks', async () => {
    const itemId = await dismissed.ofSession();
    const message = question();

    await served.deliverAsBench([message]);

    expect(await served.openNeedsYou()).toMatchObject([
      { id: itemId, asks: [{ questionId: message.id }] },
    ]);
  });

  it('lists the dismissed item of a subagent again with a question that subagent then asks', async () => {
    const itemId = await dismissed.ofSubagent({ agentId: 'plan-1' });
    const message = AgentQuestionFixtures.subagentMessage('plan-1');

    await served.deliverAsBench([message]);

    expect(await served.openNeedsYou()).toMatchObject([
      { id: itemId, agentId: 'plan-1', asks: [{ questionId: message.id }] },
    ]);
  });

  it('keeps a dismissed item unlisted while no question is open on it', async () => {
    await dismissed.ofSession();

    expect(await served.openNeedsYou()).toEqual([]);
  });

  it('keeps the dismissed item with its mailbox question when a different question heartbeat follows', async () => {
    const itemId = await dismissed.ofSession();
    const message = question();
    await served.deliverAsBench([message]);

    await asked.heartbeatQuestion({ text: 'Allow git push?' });

    expect(await served.openNeedsYou()).toMatchObject([
      { id: itemId, resolvedAt: null, asks: [{ questionId: message.id }] },
    ]);
  });
});
