import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { bench } from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import { AgentQuestionFixtures } from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import { QuestionsHarness } from '#src/questions/__tests__/support/questions-harness.ts';

let served: QuestionsHarness;
let adaId: string;

beforeEach(async () => {
  served = await QuestionsHarness.start();
  await served.useBenchKey(bench);
  adaId = served.ownerId();
});

afterEach(async () => {
  await served.stop();
});

const question = AgentQuestionFixtures.message;
const session = AgentQuestionFixtures.SESSION;

describe('POST /api/agents/:reporterName/mailbox for a lost session', () => {
  async function lose(): Promise<string> {
    const lost = await served.needsYouItems.open({
      reportedBy: served.benchPrincipal(),
      sessionId: session,
      agentId: null,
      question: null,
      kind: 'stopped_responding',
    });
    if (lost === null) throw new Error('The session already has an open item');
    return lost.id;
  }

  it('resolves the lost-session item, opens a needs_input item that asks the question, and pushes it once', async () => {
    const lostId = await lose();
    const message = question();

    const response = await served.deliverAsBench([message]);

    expect(response.body).toEqual({
      results: [{ outcome: 'created', questionId: message.id }],
    });
    const open = await served.openNeedsYou();
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({
      kind: 'needs_input',
      sessionId: session,
      asks: [{ questionId: message.id }],
    });
    expect(open[0]?.id).not.toBe(lostId);
    expect(served.questions.size()).toBe(1);
    expect(served.eventsOf('needs-you.resolved')).toMatchObject([
      { data: { id: lostId, kind: 'stopped_responding' } },
    ]);
    expect(served.openedEvents()).toHaveLength(1);
    expect(served.openedEvents()[0]).toMatchObject({
      audience: { kind: 'person', userId: adaId },
      data: {
        id: open[0]?.id,
        kind: 'needs_input',
        asks: [{ questionId: message.id }],
      },
    });
  });

  it('links a second question to the item the first opened and announces no second resolution', async () => {
    await lose();
    await served.deliverAsBench([question()]);

    await served.deliverAsBench([question()]);

    expect(await served.openNeedsYou()).toHaveLength(1);
    expect(served.eventsOf('needs-you.resolved')).toHaveLength(1);
  });
});
