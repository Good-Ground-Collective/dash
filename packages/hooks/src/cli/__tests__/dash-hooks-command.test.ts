import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AskScenario } from '#src/__tests__/support/ask-scenario/ask-scenario.js';

let scenario: AskScenario;

beforeEach(async () => {
  scenario = new AskScenario();
  await scenario.setUp();
});

afterEach(async () => {
  await scenario.remove();
});

describe('dash-hooks pre-tool-use for AskUserQuestion', () => {
  it('prints nothing, writes only the heartbeat, and does not wait when the session is not routed', async () => {
    const result = await scenario.runProcess();

    expect(result).toEqual({ code: 0, stdout: '', stderr: '' });
    expect(await scenario.state.heartbeats(AskScenario.SESSION)).toHaveLength(
      1,
    );
    const { questions } = await scenario.outbox();
    expect(questions).toEqual([]);
  });

  it('writes the heartbeat, then holds for Dash and prints the answer for a routed session', async () => {
    await scenario.setRole('orchestrator');

    const running = scenario.runProcess();
    const id = await scenario.waitForQuestionId();
    await scenario.answerWith(id, [
      { question: 'Pick a color', selected: ['Green'] },
      { question: 'Pick toppings', selected: ['Cheese', 'Olives'] },
    ]);
    const result = await running;

    expect(result.code).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'allow',
        permissionDecisionReason: 'Answered in Dash',
        updatedInput: {
          questions: AskScenario.RAW_QUESTIONS,
          answers: {
            'Pick a color': 'Green',
            'Pick toppings': 'Cheese, Olives',
          },
        },
      },
    });
    expect(await scenario.state.heartbeats(AskScenario.SESSION)).toHaveLength(
      1,
    );
  });

  it('holds for a worker while the owner is away, and lets the dialog appear when the owner returns', async () => {
    await scenario.setAway(true);

    const running = scenario.runProcess();
    await scenario.waitForQuestionId();
    await scenario.setAway(false);
    const result = await running;

    expect(result).toEqual({ code: 0, stdout: '', stderr: '' });
    const { answers } = await scenario.outbox();
    expect(answers[0]?.payload).toMatchObject({
      outcome: 'withdrawn',
      reason: 'away-off',
    });
  });
});
