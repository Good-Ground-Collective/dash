import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { bench } from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import { AgentQuestionFixtures } from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import { QuestionsHarness } from '#src/questions/__tests__/support/questions-harness.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

let served: QuestionsHarness;
let questionId: string;
let itemId: string;

beforeEach(async () => {
  served = await QuestionsHarness.start();
  await served.useBenchKey(bench);
  const message = AgentQuestionFixtures.message();
  await served.deliverAsBench([message]);
  questionId = message.id;
  itemId = await served.itemOf(questionId);
});

afterEach(async () => {
  await served.stop();
});

describe('POST /api/needs-you/:id/answer the question the person saw', () => {
  it('answers 400 for a body without a question id and leaves the question open', async () => {
    const response = await served.answer({
      itemId,
      payload: JSON.stringify({ answers: [{ selected: ['In memory'] }] }),
    });

    expect(response.statusCode).toBe(400);
    expect((await served.questions.find(questionId))?.status).toBe('open');
  });

  it('answers 404 for a question id that does not exist or is linked to another item', async () => {
    const other = AgentQuestionFixtures.message();
    await served.deliverAsBench([other], 'seth-laptop');
    await served.questions.linkNeedsYouItem({
      id: other.id,
      needsYouItemId: crypto.randomUUID(),
    });

    const unknown = await served.answer({
      itemId,
      payload: AgentQuestionFixtures.answerBody(crypto.randomUUID()),
    });
    const elsewhere = await served.answer({
      itemId,
      payload: AgentQuestionFixtures.answerBody(other.id),
    });

    expect([unknown.statusCode, elsewhere.statusCode]).toEqual([404, 404]);
    expect((await served.questions.find(questionId))?.status).toBe('open');
    expect((await served.questions.find(other.id))?.status).toBe('open');
  });
});

describe('POST /api/needs-you/:id/answer a stale submission', () => {
  it('answers 409 with the answered question to a stale submission, leaves the other question open, and answers the other when its id is sent', async () => {
    const second = AgentQuestionFixtures.message();
    await served.deliverAsBench([second]);
    await served.answer({
      itemId,
      payload: AgentQuestionFixtures.answerBody(questionId),
    });

    const stale = await served.answer({
      itemId,
      payload: AgentQuestionFixtures.answerBody(questionId, ['On disk']),
    });

    expect(stale).toMatchObject({
      statusCode: 409,
      body: {
        closed: {
          outcome: 'answered',
          answeredIn: 'dash',
          answers: [{ selected: ['In memory'] }],
        },
      },
    });
    expect(await served.questions.find(second.id)).toMatchObject({
      status: 'open',
      answer: null,
    });

    const fresh = await served.answer({
      itemId,
      payload: AgentQuestionFixtures.answerBody(second.id, ['On disk']),
    });

    expect(fresh.statusCode).toBe(200);
    expect(fresh.body).toMatchObject({
      payload: { questionId: second.id, answers: [{ selected: ['On disk'] }] },
    });
  });
});

describe('POST /api/needs-you/:id/answer keeping decisions', () => {
  const kept = AgentQuestionFixtures.messageWithLinksAndKeepDecision();
  let keptItemId: string;
  let payload: string;

  const decisions = () =>
    served.missionNotes.listForScope({
      workspaceId: foundingWorkspaceId,
      repository: 'acme/widgets',
      scopeKind: 'epic',
      scopeId: '978',
    });

  beforeEach(async () => {
    await served.deliverAsBench([kept]);
    keptItemId = await served.itemOf(kept.id);
    payload = AgentQuestionFixtures.answerBody(kept.id);
  });

  it('stores a decision authored by the owner, answered in Dash', async () => {
    const response = await served.answer({ itemId: keptItemId, payload });

    expect(response.statusCode).toBe(200);
    expect(await decisions()).toMatchObject([
      {
        kind: 'decision',
        fields: { choice: 'In memory' },
        author: { kind: 'owner', answeredIn: 'dash', questionId: kept.id },
        questionId: kept.id,
        questionIndex: 0,
      },
    ]);
  });

  it('stores one decision when the same answer is sent twice', async () => {
    await served.answer({ itemId: keptItemId, payload });
    const again = await served.answer({ itemId: keptItemId, payload });

    expect(again.statusCode).toBe(409);
    expect(await decisions()).toHaveLength(1);
  });

  it('settles the answer when the decision cannot be stored', async () => {
    vi.spyOn(served.missionNotes, 'insertFromQuestion').mockRejectedValue(
      new Error('The store is down'),
    );

    const response = await served.answer({ itemId: keptItemId, payload });

    expect(response.statusCode).toBe(200);
    expect((await served.questions.find(kept.id))?.status).toBe('answered');
    expect(await decisions()).toEqual([]);
    expect(served.eventsOf('question.closed')).toMatchObject([
      { data: { questionId: kept.id, outcome: 'answered' } },
    ]);
  });

  it('stores no decision for a question without keepDecision', async () => {
    await served.answer({
      itemId,
      payload: AgentQuestionFixtures.answerBody(questionId),
    });

    expect(served.missionNotes.size()).toBe(0);
  });
});

describe('POST /api/needs-you/:id/answer a second member', () => {
  it('takes their answer, records it as theirs, and says so to them and the owner', async () => {
    const grace = await served.accounts.signIn({ email: 'grace@example.com' });
    const graceId = served.accounts.personIdOf({ email: 'grace@example.com' });

    const response = await served.answer({
      itemId,
      payload: AgentQuestionFixtures.answerBody(questionId),
      headers: { cookie: grace },
    });

    expect(response.statusCode).toBe(200);
    expect(await served.questions.find(questionId)).toMatchObject({
      answeredByUserId: graceId,
    });
    expect(
      served.eventsOf('question.closed').map(({ audience }) => audience),
    ).toEqual(
      [served.ownerId(), graceId].map((userId) => ({
        kind: 'person',
        userId,
        workspaceId: foundingWorkspaceId,
      })),
    );
  });

  it('answers 404 to a member of another workspace', async () => {
    const grace = await served.accounts.memberOfAnotherWorkspace();

    const response = await served.answer({
      itemId,
      payload: AgentQuestionFixtures.answerBody(questionId),
      headers: { cookie: grace },
    });

    expect(response).toMatchObject({
      statusCode: 404,
      body: { code: 'QUESTION_NOT_FOUND' },
    });
    expect((await served.questions.find(questionId))?.status).toBe('open');
  });
});
