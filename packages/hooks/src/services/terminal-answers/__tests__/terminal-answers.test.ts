import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

import { agentAnswer } from '@good-ground-collective/agentic-communication-standards';
import { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ClaudeCodeFixtures } from '#src/__tests__/support/claude-code-fixtures/claude-code-fixtures.js';
import { HookProcess } from '#src/__tests__/support/hook-process/hook-process.js';
import { ScratchState } from '#src/__tests__/support/scratch-state.js';
import { askedQuestionsSchema } from '#src/services/dash-ask-router/asked-questions-schema.js';
import { MailboxTerminalAnswers } from '#src/services/terminal-answers/terminal-answers.js';
import { FileWithdrawnAsks } from '#src/services/withdrawn-asks/withdrawn-asks.js';

/** A scratch state holding withdrawn asks, with helpers to play the `PostToolUse` that follows and read what the hook wrote. */
class TerminalScenario {
  readonly state = new ScratchState();
  readonly withdrawnAsks = new FileWithdrawnAsks({ config: this.state.config });
  readonly answers = new MailboxTerminalAnswers({ config: this.state.config });

  /** Records the ask of a captured `PreToolUse` as withdrawn. */
  async withdraw(props: { file: string; toolUseId: string }): Promise<void> {
    await this.withdrawnAsks.record({
      sessionId: TerminalScenario.SESSION,
      toolUseId: props.toolUseId,
      questionId: TerminalScenario.QUESTION_ID,
      questions: askedQuestionsSchema.parse(
        ClaudeCodeFixtures.toolInput(props.file)['questions'],
      ),
    });
  }

  /** Every `agent.answer` in the session's outbox. */
  async written() {
    const { outboxDirectory } = new SessionMailbox({
      root: this.state.config.mailboxRoot,
      sessionId: TerminalScenario.SESSION,
    });
    const names = await readdir(outboxDirectory).catch(() => []);

    return Promise.all(
      names
        .filter((name) => !name.startsWith('.'))
        .map(async (name) =>
          agentAnswer.schema.parse(
            JSON.parse(
              await readFile(path.join(outboxDirectory, name), 'utf8'),
            ),
          ),
        ),
    );
  }

  static readonly QUESTION_ID = '0198f3c2-7d5e-7a41-9b0c-3f2a6d1e8c56';
  static readonly SESSION = '00000000-0000-4000-8000-000000000001';

  static optionPost() {
    return TerminalScenario.postToolUse(
      ClaudeCodeFixtures.TERMINAL_OPTION_POST,
    );
  }

  static postToolUse(
    file: string,
    overrides: Parameters<typeof ClaudeCodeFixtures.payload>[1] = {},
  ) {
    return {
      command: 'post-tool-use',
      harness: 'claude-code' as const,
      stdin: JSON.stringify(ClaudeCodeFixtures.payload(file, overrides)),
    };
  }
}

let scenario: TerminalScenario;

beforeEach(() => {
  scenario = new TerminalScenario();
});

afterEach(async () => {
  await scenario.state.remove();
});

describe('MailboxTerminalAnswers with a withdrawn ask', () => {
  beforeEach(async () => {
    await scenario.withdraw({
      file: ClaudeCodeFixtures.TERMINAL_OPTION_PRE,
      toolUseId: 'toolu_fixture_option',
    });
  });

  it('sends the terminal choice for a withdrawn ask', async () => {
    const sent = await scenario.answers.send(TerminalScenario.optionPost());

    expect(sent).toBe(true);
    const answers = await scenario.written();
    expect(answers).toHaveLength(1);
    expect(answers[0]?.payload).toEqual({
      questionId: TerminalScenario.QUESTION_ID,
      sessionId: TerminalScenario.SESSION,
      outcome: 'answered',
      answeredIn: 'terminal',
      answers: [
        {
          question:
            'Are you planning to build something new in this project today?',
          selected: ['Yes'],
        },
      ],
    });
  });

  it('deletes the record after sending', async () => {
    await scenario.answers.send(TerminalScenario.optionPost());
    const again = await scenario.answers.send(TerminalScenario.optionPost());

    expect(again).toBe(false);
    expect(
      await scenario.withdrawnAsks.find({
        sessionId: TerminalScenario.SESSION,
        toolUseId: 'toolu_fixture_option',
      }),
    ).toBeUndefined();
    expect(await scenario.written()).toHaveLength(1);
  });
});

describe('MailboxTerminalAnswers with a call it does not answer', () => {
  beforeEach(async () => {
    await scenario.withdraw({
      file: ClaudeCodeFixtures.TERMINAL_OPTION_PRE,
      toolUseId: 'toolu_fixture_option',
    });
  });

  it('does nothing for a call of another tool, event or harness', async () => {
    const post = TerminalScenario.optionPost();

    const results = await Promise.all([
      scenario.answers.send({ ...post, harness: 'codex' }),
      scenario.answers.send({ ...post, command: 'pre-tool-use' }),
      scenario.answers.send(
        TerminalScenario.postToolUse(ClaudeCodeFixtures.TERMINAL_OPTION_POST, {
          tool_name: 'Bash',
        }),
      ),
    ]);

    expect(results).toEqual([false, false, false]);
    expect(await scenario.written()).toEqual([]);
  });

  it('sends nothing when the tool result holds no answers, and forgets the ask', async () => {
    const sent = await scenario.answers.send(
      TerminalScenario.postToolUse(ClaudeCodeFixtures.TERMINAL_OPTION_POST, {
        tool_response: {},
      }),
    );

    expect(sent).toBe(false);
    expect(await scenario.written()).toEqual([]);
    expect(
      await scenario.withdrawnAsks.find({
        sessionId: TerminalScenario.SESSION,
        toolUseId: 'toolu_fixture_option',
      }),
    ).toBeUndefined();
  });
});

describe('MailboxTerminalAnswers without a withdrawn ask', () => {
  it('does nothing without a record', async () => {
    const sent = await scenario.answers.send(TerminalScenario.optionPost());

    expect(sent).toBe(false);
    expect(await scenario.written()).toEqual([]);
  });
});

/** Hand-written, not captured: no multi-select `PostToolUse` exists, so the ", " join is assumed. */
const handWrittenMultiSelectAnswers = {
  'Pick toppings': 'Cheese, Olives',
  'Pick sauces': 'Red, Garlic',
};

describe('MailboxTerminalAnswers choices', () => {
  it('keeps free text as other, not as a choice', async () => {
    await scenario.withdraw({
      file: ClaudeCodeFixtures.TERMINAL_FREE_TEXT_PRE,
      toolUseId: 'toolu_fixture_free_text',
    });

    await scenario.answers.send(
      TerminalScenario.postToolUse(ClaudeCodeFixtures.TERMINAL_FREE_TEXT_POST),
    );

    expect((await scenario.written())[0]?.payload.answers).toEqual([
      {
        question: 'What kind of thing do you want to build?',
        selected: [],
        other: 'A vr app',
      },
    ]);
  });

  it('keeps multi-select choices and free text', async () => {
    await scenario.withdrawnAsks.record({
      sessionId: TerminalScenario.SESSION,
      toolUseId: 'toolu_fixture_option',
      questionId: TerminalScenario.QUESTION_ID,
      questions: askedQuestionsSchema.parse([
        {
          question: 'Pick toppings',
          header: 'Toppings',
          multiSelect: true,
          options: [{ label: 'Cheese' }, { label: 'Olives' }],
        },
        {
          question: 'Pick sauces',
          header: 'Sauces',
          multiSelect: true,
          options: [{ label: 'Red' }, { label: 'White' }],
        },
        {
          question: 'Pick sides',
          header: 'Sides',
          multiSelect: true,
          options: [{ label: 'Salad' }],
        },
      ]),
    });

    await scenario.answers.send(
      TerminalScenario.postToolUse(ClaudeCodeFixtures.TERMINAL_OPTION_POST, {
        tool_response: { answers: handWrittenMultiSelectAnswers },
      }),
    );

    expect((await scenario.written())[0]?.payload.answers).toEqual([
      { question: 'Pick toppings', selected: ['Cheese', 'Olives'] },
      { question: 'Pick sauces', selected: [], other: 'Red, Garlic' },
      { question: 'Pick sides', selected: [] },
    ]);
  });
});

describe('dash-hooks post-tool-use', () => {
  it('sends the terminal choice from the real hook process', async () => {
    await scenario.withdraw({
      file: ClaudeCodeFixtures.TERMINAL_OPTION_PRE,
      toolUseId: 'toolu_fixture_option',
    });

    const run = await HookProcess.run({
      stateDirectory: scenario.state.directory,
      command: 'post-tool-use',
      stdin: TerminalScenario.optionPost().stdin,
      env: { AGENTIC_STATE_DIR: scenario.state.config.mailboxRoot },
    });

    expect(run.code).toBe(0);
    expect(
      (await scenario.written()).map(({ payload }) => payload.outcome),
    ).toEqual(['answered']);
  });
});
