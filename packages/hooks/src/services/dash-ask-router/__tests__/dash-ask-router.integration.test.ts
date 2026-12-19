import { stat } from 'node:fs/promises';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { FileMissionScopeStore } from '#src/services/mission-scope/mission-scope-store.js';
import { FileWithdrawnAsks } from '#src/services/withdrawn-asks/withdrawn-asks.js';
import { AskScenario } from '#src/__tests__/support/ask-scenario/ask-scenario.js';

let scenario: AskScenario;

beforeEach(async () => {
  scenario = new AskScenario();
  await scenario.setUp();
});

afterEach(async () => {
  await scenario.remove();
});

describe('MailboxDashAskRouter mission links', () => {
  const answerNothing = async (questionId: string) => {
    await scenario.answerWith(questionId, []);
  };

  it("adds the mission's epic link to a routed question", async () => {
    await scenario.setRole('orchestrator');
    await new FileMissionScopeStore({ config: scenario.state.config }).record({
      sessionId: AskScenario.SESSION,
      harness: 'claude-code',
      kind: 'epic',
      id: '979',
      cwd: scenario.workspace,
      repository: 'acme/widgets',
      startedAt: '2026-12-04T09:00:00.000Z',
    });

    await scenario.ask(answerNothing);

    const { questions } = await scenario.outbox();
    expect(questions[0]?.payload.links).toEqual({
      repository: 'acme/widgets',
      branch: 'feat/example',
      epic: 'acme/widgets#979',
    });
  });

  it('adds no link without a mission', async () => {
    await scenario.setRole('orchestrator');

    await scenario.ask(answerNothing);

    const { questions } = await scenario.outbox();
    expect(questions[0]?.payload.links).not.toHaveProperty('epic');
    expect(questions[0]?.payload.links).not.toHaveProperty('initiative');
  });
});

describe('MailboxDashAskRouter withdrawn asks', () => {
  const withdrawnAsks = () =>
    new FileWithdrawnAsks({ config: scenario.state.config });
  const key = { sessionId: AskScenario.SESSION, toolUseId: 'toolu_01ABC123' };

  it('records a withdrawn ask by tool_use_id', async () => {
    await scenario.setRole('orchestrator');
    await scenario.ask((questionId) =>
      scenario.answerWith(questionId, [], 'cancelled'),
    );

    const { questions } = await scenario.outbox();
    expect(await withdrawnAsks().find(key)).toMatchObject({
      questionId: questions[0]?.id,
      questions: [
        {
          question: 'Pick a color',
          options: [{ label: 'Red' }, { label: 'Green' }],
        },
        { question: 'Pick toppings', multiSelect: true },
      ],
    });
  });

  it('records the ask when "I\'m away" switches off', async () => {
    await scenario.setAway(true);
    await scenario.ask(() => scenario.setAway(false));

    const { questions } = await scenario.outbox();
    expect((await withdrawnAsks().find(key))?.questionId).toBe(
      questions[0]?.id,
    );
  });

  it('records nothing for a refused question', async () => {
    await scenario.setRole('orchestrator');
    await scenario.ask((questionId) =>
      scenario.answerWith(questionId, [], 'refused'),
    );

    expect(await withdrawnAsks().find(key)).toBeUndefined();
    await expect(
      stat(scenario.state.config.withdrawnAsksDirectory),
    ).rejects.toMatchObject({ code: 'ENOENT' });
  });
});
