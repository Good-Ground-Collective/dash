import { mkdir, stat, writeFile } from 'node:fs/promises';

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

describe('MailboxDashAskRouter routing', () => {
  it('does not route a worker session while the owner is not away', async () => {
    expect(await scenario.router().routes(scenario.invocation())).toBe(false);
  });

  it('does not route when the away cache says the owner is present', async () => {
    await scenario.setAway(false);

    expect(await scenario.router().routes(scenario.invocation())).toBe(false);
  });

  it('routes a worker session while the owner is away', async () => {
    await scenario.setAway(true);

    expect(await scenario.router().routes(scenario.invocation())).toBe(true);
  });

  it('routes an orchestrator session whether or not the owner is away', async () => {
    await scenario.setRole('orchestrator');

    expect(await scenario.router().routes(scenario.invocation())).toBe(true);
  });

  it('treats a session whose descriptor says worker as a worker', async () => {
    await scenario.setRole('worker');

    expect(await scenario.router().routes(scenario.invocation())).toBe(false);
  });

  it('never routes other tools, other events or other harnesses', async () => {
    await scenario.setRole('orchestrator');
    const router = scenario.router();

    expect(
      await router.routes(
        scenario.invocation({ stdin: scenario.stdin({ toolName: 'Bash' }) }),
      ),
    ).toBe(false);
    expect(await router.routes(scenario.invocation({ command: 'stop' }))).toBe(
      false,
    );
    expect(await router.routes(scenario.invocation({ harness: 'codex' }))).toBe(
      false,
    );
    expect(
      await router.routes(scenario.invocation({ stdin: 'not json' })),
    ).toBe(false);
  });
});

describe('MailboxDashAskRouter question', () => {
  it('is a blocking agent.question built from the raw tool input', async () => {
    await scenario.setRole('orchestrator');

    await scenario.ask(async (questionId) => {
      await scenario.answerWith(questionId, []);
    });

    const { questions } = await scenario.outbox();
    expect(questions).toHaveLength(1);
    expect(questions[0]?.payload).toMatchObject({
      sessionId: AskScenario.SESSION,
      harness: 'claude-code',
      blocking: true,
      toolUseId: 'toolu_01ABC123',
      links: { repository: 'acme/widgets', branch: 'feat/example' },
      questions: [
        {
          question: 'Pick a color',
          header: 'Color',
          multiSelect: false,
          options: [
            { label: 'Red', description: 'Warm', preview: '#f00' },
            { label: 'Green' },
          ],
        },
        { question: 'Pick toppings', header: 'Toppings', multiSelect: true },
      ],
    });
    expect(questions[0]?.payload.context).toContain('acme/widgets on branch');
    expect(questions[0]?.payload.questions[0]?.options[1]).not.toHaveProperty(
      'description',
    );
  });

  it('has no links when the working directory is not a repository', async () => {
    await scenario.setRole('orchestrator');

    await scenario.ask(
      async (questionId) => {
        await scenario.answerWith(questionId, []);
      },
      { stdin: scenario.stdin({ cwd: scenario.state.directory }) },
    );

    const { questions } = await scenario.outbox();
    expect(questions[0]?.payload.links).toBeUndefined();
    expect(questions[0]?.payload.context).not.toContain(' in ');
  });
});

describe('MailboxDashAskRouter answers', () => {
  it('allows the tool with a single-select answer and the raw questions echoed back', async () => {
    await scenario.setRole('orchestrator');
    let file = '';

    const output = await scenario.ask(async (questionId) => {
      file = await scenario.answerWith(questionId, [
        { question: 'Pick a color', selected: ['Green'] },
        { question: 'Pick toppings', selected: ['Cheese'] },
      ]);
    });

    expect(output).toEqual({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'allow',
        permissionDecisionReason: 'Answered in Dash',
        updatedInput: {
          questions: AskScenario.RAW_QUESTIONS,
          answers: { 'Pick a color': 'Green', 'Pick toppings': 'Cheese' },
        },
      },
    });
    await expect(stat(file)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('joins multi-select labels with a comma and a space', async () => {
    await scenario.setRole('orchestrator');

    const output = await scenario.ask(async (questionId) => {
      await scenario.answerWith(questionId, [
        { question: 'Pick a color', selected: ['Green'] },
        { question: 'Pick toppings', selected: ['Cheese', 'Olives'] },
      ]);
    });

    expect(output?.hookSpecificOutput.updatedInput.answers).toEqual({
      'Pick a color': 'Green',
      'Pick toppings': 'Cheese, Olives',
    });
  });
});

describe('MailboxDashAskRouter answer mapping', () => {
  it('uses the Other text as the answer, matching questions by text and then by order', async () => {
    await scenario.setRole('orchestrator');

    const output = await scenario.ask(async (questionId) => {
      await scenario.answerWith(questionId, [
        { question: 'Reworded', selected: ['Red'] },
        { question: 'Pick toppings', selected: [], other: 'Anchovies' },
      ]);
    });

    expect(output?.hookSpecificOutput.updatedInput.answers).toEqual({
      'Pick a color': 'Red',
      'Pick toppings': 'Anchovies',
    });
  });

  it('leaves a skipped question out of the answers', async () => {
    await scenario.setRole('orchestrator');

    const output = await scenario.ask(async (questionId) => {
      await scenario.answerWith(questionId, [
        { question: 'Pick a color', selected: [] },
        { question: 'Pick toppings', selected: ['Olives'] },
      ]);
    });

    expect(output?.hookSpecificOutput.updatedInput.answers).toEqual({
      'Pick toppings': 'Olives',
    });
  });
});

describe('MailboxDashAskRouter cancel and failure', () => {
  it('lets the terminal dialog appear and withdraws when Dash cancelled the question', async () => {
    await scenario.setRole('orchestrator');
    let file = '';

    const output = await scenario.ask(async (questionId) => {
      file = await scenario.answerWith(questionId, [], 'cancelled');
    });

    expect(output).toBeUndefined();
    await expect(stat(file)).rejects.toMatchObject({ code: 'ENOENT' });
    const { questions, answers } = await scenario.outbox();
    expect(answers[0]?.payload).toMatchObject({
      questionId: questions[0]?.id,
      outcome: 'withdrawn',
      reason: 'agent',
      answeredIn: 'terminal',
    });
  });

  it('lets the terminal dialog appear without sending a withdraw when Dash refused the question', async () => {
    await scenario.setRole('orchestrator');
    await scenario.ask((id) => scenario.answerWith(id, [], 'refused'));
    expect(await scenario.relayedKinds()).toEqual(['agent.question']);
  });

  it('withdraws and fails when the answer file is not an agent.answer for the question', async () => {
    await scenario.setRole('orchestrator');

    await expect(
      scenario.ask(async (questionId) => {
        const mailbox = await scenario.mailbox();
        await mkdir(mailbox.inboxDirectory, { recursive: true });
        await writeFile(mailbox.answerFile(questionId), '{"nope":true}');
      }),
    ).rejects.toThrow('not an agent.answer');

    const { answers } = await scenario.outbox();
    expect(answers[0]?.payload.outcome).toBe('withdrawn');
  });
});

describe('MailboxDashAskRouter withdrawal', () => {
  it('withdraws and falls through when "I\'m away" switches off for a worker', async () => {
    await scenario.setAway(true);

    const output = await scenario.ask(async () => {
      await scenario.setAway(false);
    });

    expect(output).toBeUndefined();
    const { questions, answers } = await scenario.outbox();
    expect(answers[0]?.payload).toEqual({
      questionId: questions[0]?.id,
      sessionId: AskScenario.SESSION,
      outcome: 'withdrawn',
      reason: 'away-off',
      answeredIn: 'terminal',
      answers: [],
    });
  });

  it('keeps an orchestrator session waiting when the owner is not away', async () => {
    await scenario.setRole('orchestrator');
    await scenario.setAway(false);

    const output = await scenario.ask(async (questionId) => {
      setTimeout(() => {
        void scenario.answerWith(questionId, [
          { question: 'Pick a color', selected: ['Red'] },
        ]);
      }, 150);
    });

    expect(output?.hookSpecificOutput.updatedInput.answers).toEqual({
      'Pick a color': 'Red',
    });
    expect((await scenario.outbox()).answers).toEqual([]);
  });

  it('withdraws a margin before the timeout and falls through', async () => {
    await scenario.setRole('orchestrator');
    const started = Date.now();

    const output = await scenario.ask(async () => undefined, {
      subject: scenario.router({ timeoutMs: 400, withdrawMarginMs: 200 }),
    });

    expect(output).toBeUndefined();
    expect(Date.now() - started).toBeLessThan(400);
    const { questions, answers } = await scenario.outbox();
    expect(answers[0]?.payload).toMatchObject({
      questionId: questions[0]?.id,
      outcome: 'withdrawn',
      reason: 'agent',
      answeredIn: 'terminal',
    });
  });
});

describe('MailboxDashAskRouter interrupt', () => {
  it('withdraws once with reason agent and returns nothing when interrupted while waiting', async () => {
    const interrupt = new AbortController();

    const output = await scenario.ask(
      async () => {
        interrupt.abort();
      },
      { interrupt: interrupt.signal },
    );

    expect(output).toBeUndefined();
    const { questions, answers } = await scenario.outbox();
    expect(answers).toHaveLength(1);
    expect(answers[0]?.payload).toEqual({
      questionId: questions[0]?.id,
      sessionId: AskScenario.SESSION,
      outcome: 'withdrawn',
      reason: 'agent',
      answeredIn: 'terminal',
      answers: [],
    });
  });
});

describe('MailboxDashAskRouter withdrawal order', () => {
  it('relays the question before an away-off withdrawal', async () => {
    await scenario.setAway(true);

    await scenario.ask(async () => {
      await scenario.setAway(false);
    });

    expect(await scenario.relayedKinds()).toEqual([
      'agent.question',
      'agent.answer',
    ]);
  });

  it('relays the question before a cancel withdrawal', async () => {
    await scenario.setRole('orchestrator');

    await scenario.ask(async (questionId) => {
      await scenario.answerWith(questionId, [], 'cancelled');
    });

    expect(await scenario.relayedKinds()).toEqual([
      'agent.question',
      'agent.answer',
    ]);
  });

  it('relays the question before an interrupt withdrawal', async () => {
    const interrupt = new AbortController();

    await scenario.ask(
      async () => {
        interrupt.abort();
      },
      { interrupt: interrupt.signal },
    );

    expect(await scenario.relayedKinds()).toEqual([
      'agent.question',
      'agent.answer',
    ]);
  });
});
